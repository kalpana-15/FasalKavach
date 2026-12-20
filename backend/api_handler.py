"""
FasalKavach Unified AWS Lambda API Router (API Gateway HTTP API v2).
Routes:
  - GET  /api/health
  - POST /api/auth/request-otp, POST /api/auth/verify-otp, GET /api/auth/me
  - GET  /api/plots (?phone=...), POST /api/plots
  - POST /api/evaluate
  - POST /api/feedback
  - POST /api/leaf-triage
  - POST /api/chat, POST /api/chat-audio
  - GET  /api/admin/sarpanch, POST /api/admin/sarpanch, POST /api/admin/run-batch
  - GET  /a/{plot_id}  -> 302 redirect to S3 pre-signed Polly MP3 URL (or JSON in MOCK_AWS)
"""

import base64
from email.parser import BytesParser
from email.policy import default as email_policy
import json
import os
from urllib.parse import parse_qs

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

MOCK_AWS = os.getenv("MOCK_AWS", "true").lower() == "true"
ALLOW_ANON_DEV = os.getenv("ALLOW_ANON_DEV", "false").lower() == "true"

DEV_ANON_USER = {
    "user_id": "user-dev-anon",
    "name": "Local Dev Session",
    "phone_number": "+919800000001",
    "role": "ADMIN",
    "assigned_cluster_ids": [],
}

CORS_HEADERS = {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
}


def _response(status: int, payload: dict, extra_headers: dict = None) -> dict:
    headers = {**CORS_HEADERS, **(extra_headers or {})}
    return {
        "statusCode": status,
        "headers": headers,
        "body": json.dumps(payload, ensure_ascii=False),
    }


def _get_caller(headers: dict, require_auth: bool = False) -> dict:
    user = extract_user_from_headers(headers or {})
    if user:
        return user
    if not require_auth and ALLOW_ANON_DEV:
        return DEV_ANON_USER
    raise PermissionError("Missing or invalid Authorization Bearer token")


def _get_optional_caller(headers: dict) -> dict:
    """Returns authenticated user if present, else a safe public-tool caller for chat & leaf triage."""
    return extract_user_from_headers(headers or {}) or DEV_ANON_USER


def _parse_json_body(event: dict) -> dict:
    raw = event.get("body") or ""
    if not raw:
        return {}
    if event.get("isBase64Encoded"):
        raw = base64.b64decode(raw).decode("utf-8")
    return json.loads(raw) if isinstance(raw, str) else raw


def _parse_multipart_audio(event: dict) -> tuple[bytes, str, str, dict]:
    headers = {k.lower(): v for k, v in (event.get("headers") or {}).items()}
    ctype = headers.get("content-type", "")
    raw = event.get("body") or ""
    raw_bytes = (
        base64.b64decode(raw)
        if event.get("isBase64Encoded")
        else (raw.encode("utf-8") if isinstance(raw, str) else raw)
    )

    audio_bytes = b""
    filename = "voice-query.webm"
    audio_ctype = "audio/webm"
    fields = {}

    if "multipart/form-data" in ctype and raw_bytes:
        msg = BytesParser(policy=email_policy).parsebytes(
            f"Content-Type: {ctype}\r\nMIME-Version: 1.0\r\n\r\n".encode("utf-8") + raw_bytes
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

    return audio_bytes, filename, audio_ctype, fields


def lambda_handler(event, context=None):
    req_ctx = (event.get("requestContext") or {}).get("http") or {}
    method = (req_ctx.get("method") or event.get("httpMethod") or "GET").upper()
    path = event.get("rawPath") or event.get("path") or "/"
    raw_query = event.get("rawQueryString") or ""
    query_params = parse_qs(raw_query)
    if not query_params and event.get("queryStringParameters"):
        query_params = {k: [v] for k, v in event["queryStringParameters"].items() if v is not None}
    headers = event.get("headers") or {}

    if method == "OPTIONS":
        return {"statusCode": 204, "headers": CORS_HEADERS, "body": ""}

    try:
        # Public short audio link: GET /a/{plot_id}
        if method == "GET" and path.startswith("/a/"):
            plot_id = path[3:].strip("/")
            if not plot_id:
                return _response(400, {"error": "Missing plot_id"})
            resolved = resolve_short_audio_url(plot_id)
            if MOCK_AWS:
                return _response(200, resolved)
            return {
                "statusCode": 302,
                "headers": {
                    **CORS_HEADERS,
                    "Location": resolved["audio_url"],
                    "Cache-Control": "no-store",
                },
                "body": "",
            }

        if method == "GET" and path == "/api/health":
            return _response(
                200,
                {
                    "status": "ok",
                    "service": "FasalKavach",
                    "mock_aws": str(MOCK_AWS).lower(),
                    "roles_supported": ["FARMER", "SARPANCH", "ADMIN"],
                },
            )

        if method == "GET" and path == "/api/auth/me":
            user = _get_caller(headers, require_auth=True)
            return _response(200, {"user": user})

        if method == "GET" and path == "/api/plots":
            user = _get_caller(headers)
            phone_filter = (query_params.get("phone") or [None])[0]
            if phone_filter:
                matched = filter_plots_for_user(query_plots_by_phone(phone_filter), user)
                return _response(200, {"plots": matched, "query_index": "phone-index"})
            return _response(200, load_dashboard_state_for_user(user))

        if method == "GET" and path == "/api/admin/sarpanch":
            user = _get_caller(headers, require_auth=True)
            if (user.get("role") or "").upper() != "ADMIN":
                raise PermissionError("Only ADMIN can list Sarpanch accounts")
            users = list_all_users()
            sarpanch_list = [u for u in users if u.get("role") == "SARPANCH"]
            return _response(200, {"sarpanch_users": sarpanch_list, "all_users": users})

        if method == "POST":
            if path == "/api/chat-audio":
                _get_optional_caller(headers)
                ctype = next((v for k, v in headers.items() if k.lower() == "content-type"), "")
                if "application/json" in ctype.lower():
                    jbody = _parse_json_body(event)
                    raw_b64 = str(jbody.get("audio_base64") or "").split(",")[-1]
                    audio_bytes = base64.b64decode(raw_b64) if raw_b64 else b""
                    res = transcribe_and_answer_audio(
                        audio_bytes=audio_bytes,
                        filename=jbody.get("filename") or "voice-query.webm",
                        content_type=jbody.get("media_type") or "audio/webm",
                        plot=jbody.get("plot") or {},
                        evaluation=jbody.get("evaluation") or {},
                        messages=jbody.get("messages") or [],
                        language=jbody.get("language", "hindi"),
                    )
                else:
                    audio_bytes, filename, audio_ctype, fields = _parse_multipart_audio(event)
                    res = transcribe_and_answer_audio(
                        audio_bytes=audio_bytes,
                        filename=filename,
                        content_type=audio_ctype,
                        plot=json.loads(fields.get("plot") or "{}"),
                        evaluation=json.loads(fields.get("evaluation") or "{}"),
                        messages=json.loads(fields.get("messages") or "[]"),
                        language=fields.get("language", "hindi"),
                    )
                return _response(200, res)

            body = _parse_json_body(event)

            if path == "/api/tts":
                _get_optional_caller(headers)
                res = synthesize_neural_tts(
                    plain_text=body.get("text", ""),
                    dialect=body.get("dialect", "hindi"),
                )
                return _response(200, res)

            if path == "/api/auth/request-otp":
                return _response(200, request_otp(body["phone_number"]))

            if path == "/api/auth/verify-otp":
                return _response(
                    200,
                    verify_otp(body["phone_number"], body["otp"], name=body.get("name")),
                )

            if path == "/api/admin/sarpanch":
                user = _get_caller(headers, require_auth=True)
                record = assign_sarpanch_role(
                    admin_user=user,
                    phone_number=body["phone_number"],
                    name=body["name"],
                    assigned_cluster_ids=body["assigned_cluster_ids"],
                    panchayat_name=body.get("panchayat_name", ""),
                    district=body.get("district", ""),
                    state=body.get("state", "Bihar"),
                )
                return _response(200, {"sarpanch": record})

            if path == "/api/admin/run-batch":
                user = _get_caller(headers, require_auth=True)
                if (user.get("role") or "").upper() != "ADMIN":
                    raise PermissionError("Only ADMIN can trigger the 4:00 PM batch")
                return _response(
                    200, run_scheduled_4pm_batch(dispatch_sms=body.get("dispatch_sms", True))
                )

            if path == "/api/plots":
                user = _get_caller(headers)
                return _response(201, create_plot_record(user, body))

            if path == "/api/evaluate":
                user = _get_caller(headers)
                return _response(200, evaluate_and_dispatch_for_api(user, body))

            if path == "/api/feedback":
                user = _get_caller(headers)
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
                return _response(200, res)

            if path == "/api/leaf-triage":
                _get_optional_caller(headers)
                res = triage_leaf_image(
                    image_base64=body.get("image_base64", ""),
                    media_type=body.get("media_type", "image/jpeg"),
                    filename=body.get("filename", ""),
                    crop_type=body.get("crop_type", "Potato"),
                    demo_hint=body.get("demo_hint", ""),
                    dialect=body.get("dialect", "hindi"),
                )
                return _response(200, res)

            if path == "/api/chat":
                _get_optional_caller(headers)
                res = answer_fasal_salah_chat(
                    plot=body.get("plot") or {},
                    evaluation=body.get("evaluation") or {},
                    messages=body.get("messages") or [],
                    language=body.get("language", "hindi"),
                )
                return _response(200, res)

        if method in ("PUT", "PATCH") and path.startswith("/api/plots/"):
            plot_id = path[len("/api/plots/"):].strip("/")
            if not plot_id:
                return _response(400, {"error": "Missing plot_id"})
            user = _get_caller(headers)
            body = _parse_json_body(event)
            return _response(200, update_plot_record(user, plot_id, body))

        if method == "DELETE" and path.startswith("/api/plots/"):
            plot_id = path[len("/api/plots/"):].strip("/")
            if not plot_id:
                return _response(400, {"error": "Missing plot_id"})
            user = _get_caller(headers)
            return _response(200, delete_plot_record(user, plot_id))

        return _response(404, {"error": f"Route not found: {method} {path}"})
    except PermissionError as exc:
        return _response(403, {"error": str(exc)})
    except Exception as exc:
        return _response(400, {"error": str(exc)})
