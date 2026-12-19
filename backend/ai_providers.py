"""
FasalKavach Path B Free-Tier AI, TTS & Messaging Providers.
Used automatically when AWS Free Account Plan restricts Bedrock, Polly, or SNS SMS:
  - AI / Multimodal Vision: Google Gemini API (free tier) -> Bedrock -> deterministic templates
  - Hindi MP3 TTS: Amazon Polly -> gTTS (pure Python, uploaded to real S3)
  - Phone Delivery: Twilio Trial SMS / Amazon SNS (graceful) + Telegram Bot (text + MP3)
"""

import base64
import io
import json
import os
import re
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen
import uuid

GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-2.0-flash")


def _clean_env(name: str) -> str:
    val = os.getenv(name, "").strip()
    return "" if val.lower() in ("none", "null", "undefined") else val


def generate_gemini_json(
    system_prompt: str,
    user_prompt: str,
    image_bytes: bytes = None,
    image_mime: str = "image/jpeg",
    temperature: float = 0.3,
) -> dict | None:
    """Calls Google Gemini REST API (free tier) and extracts strict JSON."""
    api_key = _clean_env("GEMINI_API_KEY")
    if not api_key:
        return None

    parts = []
    if image_bytes:
        parts.append(
            {
                "inline_data": {
                    "mime_type": image_mime or "image/jpeg",
                    "data": base64.b64encode(image_bytes).decode("ascii"),
                }
            }
        )
    parts.append({"text": user_prompt})

    payload = {
        "system_instruction": {"parts": [{"text": system_prompt}]},
        "contents": [{"role": "user", "parts": parts}],
        "generationConfig": {
            "temperature": temperature,
            "responseMimeType": "application/json",
        },
    }

    url = f"https://generativelanguage.googleapis.com/v1beta/models/{GEMINI_MODEL}:generateContent?key={api_key}"
    req = Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urlopen(req, timeout=12) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        text = data["candidates"][0]["content"]["parts"][0]["text"].strip()
        match = re.search(r"\{.*\}", text, re.DOTALL)
        return json.loads(match.group(0)) if match else json.loads(text)
    except Exception:
        return None


def synthesize_gtts_mp3(plain_text: str, lang: str = "hi") -> bytes | None:
    """Synthesizes Hindi MP3 audio bytes in memory via gTTS (no AWS Polly needed)."""
    clean = re.sub(r"<[^>]+>", " ", plain_text or "")
    clean = re.sub(r"\s+", " ", clean).strip()
    if not clean:
        return None
    try:
        from gtts import gTTS

        buf = io.BytesIO()
        tts = gTTS(text=clean, lang=lang, tld="co.in")
        tts.write_to_fp(buf)
        return buf.getvalue()
    except Exception:
        return None


def send_twilio_sms(to_phone: str, message: str) -> dict | None:
    """Sends SMS via Twilio REST API (Free Trial supports verified +91 numbers)."""
    sid = _clean_env("TWILIO_ACCOUNT_SID")
    token = _clean_env("TWILIO_AUTH_TOKEN")
    from_num = _clean_env("TWILIO_FROM_NUMBER")
    if not (sid and token and from_num):
        return None

    url = f"https://api.twilio.com/2010-04-01/Accounts/{sid}/Messages.json"
    form = urlencode({"To": to_phone, "From": from_num, "Body": message}).encode("utf-8")
    creds = base64.b64encode(f"{sid}:{token}".encode("ascii")).decode("ascii")
    req = Request(
        url,
        data=form,
        headers={
            "Authorization": f"Basic {creds}",
            "Content-Type": "application/x-www-form-urlencoded",
        },
        method="POST",
    )
    try:
        with urlopen(req, timeout=10) as resp:
            res = json.loads(resp.read().decode("utf-8"))
        return {
            "status": "dispatched_twilio",
            "phone_number": to_phone,
            "message_id": res.get("sid"),
            "sms_type": "Transactional",
        }
    except (HTTPError, URLError, Exception) as exc:
        return {
            "status": "twilio_error",
            "phone_number": to_phone,
            "error": str(exc),
        }


def send_telegram_text(text: str, chat_id: str = None) -> dict | None:
    """Sends a text alert via Telegram Bot API (100% free)."""
    bot_token = _clean_env("TELEGRAM_BOT_TOKEN")
    target_chat = chat_id or _clean_env("TELEGRAM_CHAT_ID")
    if not (bot_token and target_chat):
        return None

    url = f"https://api.telegram.org/bot{bot_token}/sendMessage"
    req = Request(
        url,
        data=json.dumps({"chat_id": target_chat, "text": text}).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urlopen(req, timeout=10) as resp:
            res = json.loads(resp.read().decode("utf-8"))
        return {
            "status": "dispatched_telegram",
            "message_id": res.get("result", {}).get("message_id"),
            "chat_id": target_chat,
        }
    except Exception as exc:
        return {"status": "telegram_error", "error": str(exc)}


def send_telegram_audio(
    mp3_bytes: bytes,
    caption: str,
    title: str = "FasalKavach Advisory",
    chat_id: str = None,
) -> dict | None:
    """Uploads a playable MP3 voice advisory directly into Telegram chat."""
    bot_token = _clean_env("TELEGRAM_BOT_TOKEN")
    target_chat = chat_id or _clean_env("TELEGRAM_CHAT_ID")
    if not (bot_token and target_chat and mp3_bytes):
        return None

    boundary = f"----FasalKavachTg{uuid.uuid4().hex}"
    body = bytearray()
    for key, val in (("chat_id", target_chat), ("caption", caption[:1000]), ("title", title)):
        body.extend(f"--{boundary}\r\n".encode("utf-8"))
        body.extend(f'Content-Disposition: form-data; name="{key}"\r\n\r\n{val}\r\n'.encode("utf-8"))

    body.extend(f"--{boundary}\r\n".encode("utf-8"))
    body.extend(
        b'Content-Disposition: form-data; name="audio"; filename="advisory.mp3"\r\n'
        b"Content-Type: audio/mpeg\r\n\r\n"
    )
    body.extend(mp3_bytes)
    body.extend(f"\r\n--{boundary}--\r\n".encode("utf-8"))

    req = Request(
        f"https://api.telegram.org/bot{bot_token}/sendAudio",
        data=bytes(body),
        headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
        method="POST",
    )
    try:
        with urlopen(req, timeout=15) as resp:
            res = json.loads(resp.read().decode("utf-8"))
        return {
            "status": "dispatched_telegram_audio",
            "message_id": res.get("result", {}).get("message_id"),
        }
    except Exception as exc:
        return {"status": "telegram_audio_error", "error": str(exc)}


def send_textbee_sms(to_phone: str, message: str) -> dict | None:
    """
    Sends real SMS to any +91 mobile/feature phone via TextBee Android SMS Gateway.
    Free tier: 50 SMS/day, 300 SMS/month using your linked Android SIM (no DLT needed).
    """
    api_key = _clean_env("TEXTBEE_API_KEY")
    device_id = _clean_env("TEXTBEE_DEVICE_ID")
    if not api_key:
        return None

    payload = {
        "recipients": [to_phone],
        "message": message,
    }
    if device_id:
        payload["deviceId"] = device_id

    url = "https://api.textbee.dev/api/v1/gateway/send-sms"
    req = Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "x-api-key": api_key,
            "Content-Type": "application/json",
        },
        method="POST",
    )
    try:
        with urlopen(req, timeout=12) as resp:
            raw = resp.read().decode("utf-8")
            res = json.loads(raw) if raw.strip() else {}
        data = res.get("data", res) if isinstance(res, dict) else {}
        return {
            "status": "dispatched_textbee",
            "phone_number": to_phone,
            "message_id": data.get("smsBatchId") or data.get("_id") or res.get("id") or f"textbee-{uuid.uuid4().hex[:8]}",
            "sms_type": "Transactional",
        }
    except (HTTPError, URLError, Exception) as exc:
        return {
            "status": "textbee_error",
            "phone_number": to_phone,
            "error": str(exc),
        }
