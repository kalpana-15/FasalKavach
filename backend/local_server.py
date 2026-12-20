"""
Local HTTP bridge for FasalKavach Python Lambda handlers.
Mirrors api_handler.py over stdlib http.server with ALLOW_ANON_DEV=true default.
"""

from email.parser import BytesParser
from email.policy import default as email_policy
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
import os
from urllib.parse import parse_qs, urlparse

from ai_providers import synthesize_neural_tts
from analyze_leaf_photo import triage_leaf_image
from auth import (
    assign_sarpanch_role,
    can_access_plot,
    extract_user_from_headers,
    filter_plots_for_user,
    list_all_users,
    request_otp,
    verify_otp,
)
from chat_advisor import answer_fasal_salah_chat, transcribe_and_answer_audio
from evaluate_frost_risk import (
    create_plot_record,
    delete_plot_record,
    evaluate_and_dispatch_for_api,
    get_plot_by_id,
    load_dashboard_state_for_user,
    query_plots_by_phone,
    run_scheduled_4pm_batch,
    update_plot_record,
)
from log_farmer_feedback import record_ground_truth
from send_voice_alert import resolve_short_audio_url

PORT = int(os.getenv("PORT", "8000"))
MOCK_AWS = os.getenv("MOCK_AWS", "true").lower() == "true"
ALLOW_ANON_DEV = os.getenv("ALLOW_ANON_DEV", "true").lower() == "true"

DEV_ANON_USER = {
    "user_id": "user-dev-anon",
    "name": "Local Dev Session",
    "phone_number": "+919800000001",
    "role": "ADMIN",
    "assigned_cluster_ids": [],
}


class FasalKavachHandler(BaseHTTPRequestHandler):
    def _send_json(self, status: int, payload: dict):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self) -> dict:
        length = int(self.headers.get("Content-Length", "0"))
        if length == 0:
            return {}
        raw = self.rfile.read(length).decode("utf-8")
        return json.loads(raw)

    def _get_caller(self, require_auth: bool = False) -> dict:
        user = extract_user_from_headers(self.headers)
        if user:
            return user
        if not require_auth and ALLOW_ANON_DEV:
            return DEV_ANON_USER
        raise PermissionError("Missing or invalid Authorization Bearer token")

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
        self.end_headers()

    def do_GET(self):
        try:
            parsed = urlparse(self.path)
            path = parsed.path

            if path.startswith("/a/"):
                plot_id = path[3:].strip("/")
                if not plot_id:
                    self._send_json(400, {"error": "Missing plot_id"})
                    return
                resolved = resolve_short_audio_url(plot_id)
                if MOCK_AWS:
                    self._send_json(200, resolved)
                else:
                    self.send_response(302)
                    self.send_header("Location", resolved["audio_url"])
                    self.send_header("Access-Control-Allow-Origin", "*")
                    self.end_headers()
                return

            if path == "/api/health":
                self._send_json(
                    200,
                    {
                        "status": "ok",
                        "service": "FasalKavach",
                        "mock_aws": os.getenv("MOCK_AWS", "true"),
                        "roles_supported": ["FARMER", "SARPANCH", "ADMIN"],
                    },
                )
                return

            if path == "/api/auth/me":
                user = self._get_caller(require_auth=True)
                self._send_json(200, {"user": user})
                return

            if path == "/api/plots":
                user = self._get_caller()
                params = parse_qs(parsed.query)
                phone_filter = (params.get("phone") or [None])[0]
                if phone_filter:
                    matched = filter_plots_for_user(
                        query_plots_by_phone(phone_filter), user
                    )
                    self._send_json(
                        200, {"plots": matched, "query_index": "phone-index"}
                    )
                    return

                self._send_json(200, load_dashboard_state_for_user(user))
                return

            if path == "/api/admin/sarpanch":
                user = self._get_caller(require_auth=True)
                if user.get("role") != "ADMIN":
                    raise PermissionError("Only ADMIN can list Sarpanch accounts")
                users = list_all_users()
                sarpanch_list = [u for u in users if u.get("role") == "SARPANCH"]
                self._send_json(200, {"sarpanch_users": sarpanch_list, "all_users": users})
                return

            self._send_json(404, {"error": "Not found"})
        except PermissionError as exc:
            self._send_json(403, {"error": str(exc)})
        except Exception as exc:
            self._send_json(400, {"error": str(exc)})

    def do_PUT(self):
        try:
            path = urlparse(self.path).path
            if path.startswith("/api/plots/"):
                plot_id = path[len("/api/plots/"):].strip("/")
                user = self._get_caller()
                body = self._read_json()
                self._send_json(200, update_plot_record(user, plot_id, body))
                return
            self._send_json(404, {"error": "Not found"})
        except PermissionError as exc:
            self._send_json(403, {"error": str(exc)})
        except Exception as exc:
            self._send_json(400, {"error": str(exc)})

    def do_PATCH(self):
        self.do_PUT()

    def do_DELETE(self):
        try:
            path = urlparse(self.path).path
            if path.startswith("/api/plots/"):
                plot_id = path[len("/api/plots/"):].strip("/")
                user = self._get_caller()
                self._send_json(200, delete_plot_record(user, plot_id))
                return
            self._send_json(404, {"error": "Not found"})
        except PermissionError as exc:
            self._send_json(403, {"error": str(exc)})
        except Exception as exc:
            self._send_json(400, {"error": str(exc)})

    def do_POST(self):
        try:
            path = urlparse(self.path).path

            if path == "/api/chat-audio":
                self._get_caller()
                length = int(self.headers.get("Content-Length", "0"))
                raw_body = self.rfile.read(length) if length > 0 else b""
                ctype = self.headers.get("Content-Type", "")
                audio_bytes = b""
                filename = "voice-query.webm"
                audio_ctype = "audio/webm"
                fields = {}

                if "multipart/form-data" in ctype and raw_body:
                    msg = BytesParser(policy=email_policy).parsebytes(
                        f"Content-Type: {ctype}\r\nMIME-Version: 1.0\r\n\r\n".encode("utf-8") + raw_body
                    )
                    for part in msg.iter_parts():
                        name = part.get_param("name", header="content-disposition")
                        if name == "audio":
                            audio_bytes = part.get_payload(decode=True) or b""
                            filename = part.get_filename() or filename
                            audio_ctype = part.get_content_type() or audio_ctype
                        elif name:
                            payload = part.get_payload(decode=True) or b""
                            fields[name] = payload.decode("utf-8", errors="replace")

                res = transcribe_and_answer_audio(
                    audio_bytes=audio_bytes,
                    filename=filename,
                    content_type=audio_ctype,
                    plot=json.loads(fields.get("plot") or "{}"),
                    evaluation=json.loads(fields.get("evaluation") or "{}"),
                    messages=json.loads(fields.get("messages") or "[]"),
                    language=fields.get("language", "hindi"),
                )
                self._send_json(200, res)
                return

            body = self._read_json()

            if path == "/api/auth/request-otp":
                self._send_json(200, request_otp(body["phone_number"]))
                return

            if path == "/api/auth/verify-otp":
                self._send_json(
                    200,
                    verify_otp(body["phone_number"], body["otp"], name=body.get("name")),
                )
                return

            if path == "/api/admin/sarpanch":
                user = self._get_caller(require_auth=True)
                record = assign_sarpanch_role(
                    admin_user=user,
                    phone_number=body["phone_number"],
                    name=body["name"],
                    assigned_cluster_ids=body["assigned_cluster_ids"],
                    panchayat_name=body.get("panchayat_name", ""),
                    district=body.get("district", ""),
                    state=body.get("state", "Bihar"),
                )
                self._send_json(200, {"sarpanch": record})
                return

            if path == "/api/admin/run-batch":
                user = self._get_caller(require_auth=True)
                if user.get("role") != "ADMIN":
                    raise PermissionError("Only ADMIN can trigger the 4:00 PM batch")
                self._send_json(
                    200, run_scheduled_4pm_batch(dispatch_sms=body.get("dispatch_sms", True))
                )
                return

            if path == "/api/plots":
                user = self._get_caller()
                self._send_json(201, create_plot_record(user, body))
                return

            if path == "/api/evaluate":
                user = self._get_caller()
                self._send_json(200, evaluate_and_dispatch_for_api(user, body))
                return

            if path == "/api/feedback":
                user = self._get_caller()
                plot = get_plot_by_id(body["plot_id"])
                if not plot:
                    raise ValueError(f"Unknown plot_id: {body['plot_id']}")
                if not can_access_plot(user, plot):
                    raise PermissionError("You do not have access to log feedback for this plot")

                res = record_ground_truth(
                    plot_id=body["plot_id"],
                    outcome=body["outcome"],
                    irrigation_done=bool(body.get("irrigation_done", False)),
                    previous_alert=body.get("previous_alert", "CRITICAL_FROST"),
                )
                self._send_json(200, res)
                return

            if path == "/api/leaf-triage":
                self._get_caller()
                res = triage_leaf_image(
                    image_base64=body.get("image_base64", ""),
                    media_type=body.get("media_type", "image/jpeg"),
                    filename=body.get("filename", ""),
                    crop_type=body.get("crop_type", "Potato"),
                    demo_hint=body.get("demo_hint", ""),
                    dialect=body.get("dialect", "hindi"),
                )
                self._send_json(200, res)
                return

            if path == "/api/tts":
                res = synthesize_neural_tts(
                    plain_text=body.get("text", ""),
                    dialect=body.get("dialect", "hindi"),
                )
                self._send_json(200, res)
                return

            if path == "/api/chat":
                self._get_caller()
                res = answer_fasal_salah_chat(
                    plot=body.get("plot") or {},
                    evaluation=body.get("evaluation") or {},
                    messages=body.get("messages") or [],
                    language=body.get("language", "hindi"),
                )
                self._send_json(200, res)
                return

            self._send_json(404, {"error": "Not found"})
        except PermissionError as exc:
            self._send_json(403, {"error": str(exc)})
        except Exception as exc:
            self._send_json(400, {"error": str(exc)})

    def do_PUT(self):
        try:
            path = urlparse(self.path).path
            if path.startswith("/api/plots/"):
                plot_id = path[len("/api/plots/"):].strip("/")
                user = self._get_caller()
                body = self._read_json()
                self._send_json(200, update_plot_record(user, plot_id, body))
                return
            self._send_json(404, {"error": "Not found"})
        except PermissionError as exc:
            self._send_json(403, {"error": str(exc)})
        except Exception as exc:
            self._send_json(400, {"error": str(exc)})

    def do_PATCH(self):
        self.do_PUT()

    def do_DELETE(self):
        try:
            path = urlparse(self.path).path
            if path.startswith("/api/plots/"):
                plot_id = path[len("/api/plots/"):].strip("/")
                user = self._get_caller()
                self._send_json(200, delete_plot_record(user, plot_id))
                return
            self._send_json(404, {"error": "Not found"})
        except PermissionError as exc:
            self._send_json(403, {"error": str(exc)})
        except Exception as exc:
            self._send_json(400, {"error": str(exc)})


if __name__ == "__main__":
    print(
        f"FasalKavach local API server listening on http://localhost:{PORT} "
        f"(MOCK_AWS={os.getenv('MOCK_AWS', 'true')}, ALLOW_ANON_DEV={ALLOW_ANON_DEV})"
    )
    HTTPServer(("0.0.0.0", PORT), FasalKavachHandler).serve_forever()
