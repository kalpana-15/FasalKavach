"""
Lightweight local HTTP bridge for FasalKavach Python Lambda handlers.
Uses Python stdlib http.server so it runs with zero extra web framework setup.
"""

from datetime import datetime, timedelta, timezone
from email.parser import BytesParser
from email.policy import default as email_policy
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
import os
from urllib.parse import parse_qs, urlparse
import uuid

from analyze_leaf_photo import triage_leaf_image
from chat_advisor import answer_fasal_salah_chat, transcribe_and_answer_audio
from evaluate_frost_risk import evaluate_plot_risk, group_alerts_by_phone, query_plots_by_phone
from log_farmer_feedback import record_ground_truth
from seed_data import load_local_db, save_local_db
from send_voice_alert import generate_and_dispatch_alert

IST = timezone(timedelta(hours=5, minutes=30))
PORT = int(os.getenv("PORT", "8000"))


class FasalKavachHandler(BaseHTTPRequestHandler):
    def _send_json(self, status: int, payload: dict):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self) -> dict:
        length = int(self.headers.get("Content-Length", "0"))
        if length == 0:
            return {}
        raw = self.rfile.read(length).decode("utf-8")
        return json.loads(raw)

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def do_GET(self):
        if self.path == "/api/health":
            self._send_json(200, {"status": "ok", "service": "FasalKavach", "mock_aws": os.getenv("MOCK_AWS", "true")})
            return

        parsed = urlparse(self.path)
        if parsed.path == "/api/plots":
            params = parse_qs(parsed.query)
            phone_filter = (params.get("phone") or [None])[0]
            if phone_filter:
                matched = query_plots_by_phone(phone_filter)
                self._send_json(200, {"plots": matched, "query_index": "phone-index"})
                return

            db = load_local_db()
            plots = db.get("FasalKavach_Plots", [])
            offsets = {c["cluster_id"]: c for c in db.get("FasalKavach_ClusterOffsets", [])}
            feedback = db.get("FasalKavach_Feedback", [])
            total_savings = sum(int(c.get("estimated_savings_inr", 0)) for c in offsets.values())
            self._send_json(
                200,
                {
                    "plots": plots,
                    "cluster_offsets": list(offsets.values()),
                    "feedback_history": feedback,
                    "total_estimated_savings_inr": total_savings,
                },
            )
            return

        self._send_json(404, {"error": "Not found"})

    def do_POST(self):
        try:
            if self.path == "/api/chat-audio":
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

            if self.path == "/api/plots":
                db = load_local_db()
                area_val = float(body.get("area_value", 1.0))
                area_unit = (body.get("area_unit") or "bigha").lower()
                area_acres = round(area_val * 0.625, 2) if area_unit == "bigha" else round(area_val, 2)
                district = body.get("district", "Nalanda")
                village = body.get("village", "Block Center")
                cluster_id = f"{district.lower().replace(' ', '-')}-{village.lower().replace(' ', '-')}"

                new_plot = {
                    "plot_id": f"plot-{uuid.uuid4().hex[:6]}",
                    "farmer_name": body["farmer_name"],
                    "phone": body.get("phone") or body["phone_number"],
                    "phone_number": body.get("phone_number") or body.get("phone"),
                    "village": village,
                    "district": district,
                    "state": body.get("state", "Bihar"),
                    "pin_code": body.get("pin_code", "801302"),
                    "cluster_id": cluster_id,
                    "latitude": float(body["latitude"]),
                    "longitude": float(body["longitude"]),
                    "crop_type": body.get("crop_type", "Potato"),
                    "growth_stage": body.get("growth_stage", "Vegetative"),
                    "area_value": area_val,
                    "area_unit": area_unit,
                    "area_acres": area_acres,
                    "land_name": body.get("land_name", ""),
                    "access_type": body.get("access_type", "individual"),
                    "dialect": (body.get("dialect") or "hindi").lower(),
                    "city_forecast_temp": 8.0,
                    "created_at": datetime.now(IST).isoformat(timespec="seconds"),
                }
                db.setdefault("FasalKavach_Plots", []).append(new_plot)
                offsets = db.setdefault("FasalKavach_ClusterOffsets", [])
                if not any(c["cluster_id"] == cluster_id for c in offsets):
                    offsets.append(
                        {
                            "cluster_id": cluster_id,
                            "district": district,
                            "block": village,
                            "delta_local": 0.0,
                            "consecutive_false_positives": 0,
                            "total_reports": 0,
                            "frost_confirmed_count": 0,
                            "estimated_savings_inr": 0,
                            "updated_at": datetime.now(IST).isoformat(timespec="seconds"),
                        }
                    )
                save_local_db(db)

                cluster_delta = next(
                    (c["delta_local"] for c in offsets if c["cluster_id"] == cluster_id), 0.0
                )
                baseline_eval = evaluate_plot_risk(new_plot, delta_local=cluster_delta)
                advisory = generate_and_dispatch_alert(new_plot, baseline_eval, dispatch_sms=False)
                self._send_json(201, {"plot": new_plot, "evaluation": baseline_eval, "advisory_dispatch": advisory})
                return

            if self.path == "/api/evaluate":
                db = load_local_db()
                plots = db.get("FasalKavach_Plots", [])
                offsets = {
                    c["cluster_id"]: float(c.get("delta_local", 0.0))
                    for c in db.get("FasalKavach_ClusterOffsets", [])
                }
                plot_id = body.get("plot_id")
                plot = body.get("plot") or next((p for p in plots if p["plot_id"] == plot_id), plots[0])
                delta_local = float(body.get("delta_local", offsets.get(plot["cluster_id"], 0.0)))
                sim_override = body.get("simulator_override")

                ev = evaluate_plot_risk(plot, delta_local=delta_local, simulator_override=sim_override)
                advisory = generate_and_dispatch_alert(plot, ev, dispatch_sms=True)

                # Check shared phone siblings for consolidated digest
                siblings = [p for p in plots if p.get("phone_number") == plot.get("phone_number")]
                household_digest = None
                if len(siblings) > 1:
                    grouped_items = []
                    for sib in siblings:
                        sib_ev = (
                            ev
                            if sib["plot_id"] == plot["plot_id"]
                            else evaluate_plot_risk(
                                sib,
                                delta_local=offsets.get(sib["cluster_id"], 0.0),
                                simulator_override=sim_override,
                            )
                        )
                        grouped_items.append({"plot": sib, "evaluation": sib_ev})
                    digests = group_alerts_by_phone(grouped_items, dispatch_sms=True)
                    household_digest = digests[0] if digests else None

                self._send_json(
                    200,
                    {
                        "evaluation": ev,
                        "advisory_dispatch": advisory,
                        "household_digest": household_digest,
                    },
                )
                return

            if self.path == "/api/feedback":
                res = record_ground_truth(
                    plot_id=body["plot_id"],
                    outcome=body["outcome"],
                    irrigation_done=bool(body.get("irrigation_done", False)),
                    previous_alert=body.get("previous_alert", "CRITICAL_FROST"),
                )
                self._send_json(200, res)
                return

            if self.path == "/api/leaf-triage":
                res = triage_leaf_image(
                    image_base64=body.get("image_base64", ""),
                    media_type=body.get("media_type", "image/jpeg"),
                    filename=body.get("filename", ""),
                    crop_type=body.get("crop_type", "Potato"),
                    demo_hint=body.get("demo_hint", ""),
                )
                self._send_json(200, res)
                return

            if self.path == "/api/chat":
                res = answer_fasal_salah_chat(
                    plot=body.get("plot") or {},
                    evaluation=body.get("evaluation") or {},
                    messages=body.get("messages") or [],
                    language=body.get("language", "hindi"),
                )
                self._send_json(200, res)
                return

            self._send_json(404, {"error": "Not found"})
        except Exception as exc:
            self._send_json(400, {"error": str(exc)})


if __name__ == "__main__":
    print(f"FasalKavach local API server listening on http://localhost:{PORT} (MOCK_AWS={os.getenv('MOCK_AWS', 'true')})")
    HTTPServer(("0.0.0.0", PORT), FasalKavachHandler).serve_forever()
