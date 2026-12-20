"""
FasalKavach Path B Free-Tier AI, TTS & Messaging Providers.
Used automatically when AWS Free Account Plan restricts Bedrock, Polly, or SNS SMS:
  - AI / Multimodal Vision: Google Gemini API (free tier) -> Bedrock -> deterministic templates
  - Hindi MP3 TTS: Amazon Polly -> gTTS (pure Python, uploaded to real S3)
  - Phone Delivery: Twilio Trial SMS / Amazon SNS (graceful) + Telegram Bot (text + MP3)
"""

import asyncio
import base64
import hashlib
import io
import json
import os
import re
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen
import uuid
import wave

DEFAULT_GEMINI_CANDIDATES = (
    "gemini-flash-latest",
    "gemini-3.8-flash",
    "gemini-3-flash-preview",
    "gemini-flash-lite-latest",
)
_DISCOVERED_GEMINI_MODELS: list[str] = []
_BHASHINI_PIPELINE_CACHE: dict[str, dict] = {}
_ON_DEMAND_TTS_CACHE: dict[str, dict] = {}


def _clean_env(name: str) -> str:
    val = os.getenv(name, "").strip()
    return "" if val.lower() in ("none", "null", "undefined") else val


def _candidate_gemini_models(api_key: str) -> list[str]:
    """
    Returns ordered Gemini model IDs to try, combining optional GEMINI_MODEL env,
    live `/v1beta/models` discovery (cached per container), and modern Flash defaults.
    """
    env_model = _clean_env("GEMINI_MODEL")
    models: list[str] = []
    if env_model and env_model not in ("gemini-2.0-flash", "gemini-2.5-flash", "gemini-2.5-flash-lite"):
        models.append(env_model)

    if not _DISCOVERED_GEMINI_MODELS and api_key:
        try:
            list_url = f"https://generativelanguage.googleapis.com/v1beta/models?key={api_key}"
            req = Request(list_url, method="GET")
            with urlopen(req, timeout=6) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            discovered = []
            for m in data.get("models", []):
                name = (m.get("name") or "").replace("models/", "")
                methods = m.get("supportedGenerationMethods") or []
                lower = name.lower()
                if (
                    "generateContent" in methods
                    and "flash" in lower
                    and "2.0" not in lower
                    and "2.5" not in lower
                    and "1.5" not in lower
                    and "tts" not in lower
                    and "image" not in lower
                    and "live" not in lower
                ):
                    discovered.append(name)
            discovered.sort(
                key=lambda s: (
                    0 if "latest" in s else (1 if "3.8" in s or "3." in s else 2),
                    1 if "preview" in s or "lite" in s else 0,
                    len(s),
                )
            )
            _DISCOVERED_GEMINI_MODELS.extend(discovered[:4])
        except Exception:
            pass

    for m in DEFAULT_GEMINI_CANDIDATES:
        if m not in models:
            models.append(m)
    for m in _DISCOVERED_GEMINI_MODELS:
        if m not in models:
            models.append(m)
    if env_model and env_model not in models:
        models.append(env_model)
    return models


def _call_gemini_generate_content(
    parts: list,
    system_prompt: str,
    temperature: float = 0.3,
    timeout: int = 18,
) -> tuple[dict | None, str]:
    api_key = _clean_env("GEMINI_API_KEY")
    if not api_key:
        return None, ""

    payload = {
        "system_instruction": {"parts": [{"text": system_prompt}]},
        "contents": [{"role": "user", "parts": parts}],
        "generationConfig": {
            "temperature": temperature,
            "responseMimeType": "application/json",
        },
    }
    encoded = json.dumps(payload).encode("utf-8")

    for model_id in _candidate_gemini_models(api_key):
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model_id}:generateContent?key={api_key}"
        req = Request(
            url,
            data=encoded,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        try:
            with urlopen(req, timeout=timeout) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            text = data["candidates"][0]["content"]["parts"][0]["text"].strip()
            match = re.search(r"\{.*\}", text, re.DOTALL)
            parsed = json.loads(match.group(0)) if match else json.loads(text)
            if isinstance(parsed, dict):
                parsed.setdefault("_model_used", model_id)
            return parsed, model_id
        except HTTPError as exc:
            # Try next model on deprecated/not found (404/410), unsupported (400), or rate-limit (429/503)
            if exc.code in (400, 404, 410, 429, 503):
                continue
            return None, ""
        except Exception:
            continue
    return None, ""


def generate_gemini_json(
    system_prompt: str,
    user_prompt: str,
    image_bytes: bytes = None,
    image_mime: str = "image/jpeg",
    temperature: float = 0.3,
) -> dict | None:
    """Calls Google Gemini REST API (auto-discovered active Flash model) and extracts strict JSON."""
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
    parsed, _ = _call_gemini_generate_content(parts, system_prompt, temperature=temperature, timeout=18)
    return parsed


def generate_gemini_audio_chat(
    audio_bytes: bytes,
    audio_mime: str,
    system_prompt: str,
    user_context: str = "",
) -> dict | None:
    """
    Transcribes farmer voice audio AND answers their crop question in one Gemini multimodal call.
    Works across Brave / Chrome / mobile without requiring separate Sarvam or OpenAI ASR keys.
    """
    if not audio_bytes:
        return None
    clean_mime = (audio_mime or "audio/webm").split(";")[0].strip() or "audio/webm"
    parts = [
        {
            "inline_data": {
                "mime_type": clean_mime,
                "data": base64.b64encode(audio_bytes).decode("ascii"),
            }
        },
        {
            "text": (
                f"{user_context}\n"
                "Listen carefully to the farmer's voice recording above (it may be Hindi, Bhojpuri, Maithili, "
                "Hinglish, or English). First transcribe accurately into 'transcript', then answer concisely "
                "in 'reply' in the requested dialect."
            ).strip()
        },
    ]
    parsed, _ = _call_gemini_generate_content(parts, system_prompt, temperature=0.25, timeout=20)
    return parsed


def detect_audio_content_type(audio_bytes: bytes | None) -> str:
    if audio_bytes and audio_bytes[:4] == b"RIFF":
        return "audio/wav"
    return "audio/mpeg"


def synthesize_bhashini_tts(plain_text: str, dialect: str = "hindi") -> tuple[bytes | None, str]:
    """
    Synthesizes true regional Indian TTS (Hindi, Bhojpuri, Maithili, Indian English)
    via Digital India BHASHINI Dhruva API when credentials are configured.
    Returns (audio_bytes, language_code_used).
    """
    user_id = _clean_env("BHASHINI_USER_ID")
    ulca_key = _clean_env("BHASHINI_ULCA_API_KEY")
    inference_key = _clean_env("BHASHINI_INFERENCE_KEY")
    clean = re.sub(r"<[^>]+>", " ", plain_text or "")
    clean = re.sub(r"\s+", " ", clean).strip()
    if not (user_id and ulca_key and inference_key and clean):
        return None, ""

    lang_candidates = {
        "bhojpuri": ["bho", "hi"],
        "maithili": ["mai", "hi"],
        "hindi": ["hi"],
        "english": ["en"],
    }.get((dialect or "hindi").lower(), ["hi"])

    for lang_code in lang_candidates:
        try:
            pipe_cfg = _BHASHINI_PIPELINE_CACHE.get(lang_code)
            if not pipe_cfg:
                cfg_payload = {
                    "pipelineTasks": [
                        {"taskType": "tts", "config": {"language": {"sourceLanguage": lang_code}}}
                    ],
                    "pipelineRequestConfig": {"pipelineId": _clean_env("BHASHINI_PIPELINE_ID") or "64392f96daac500b55c543cd"},
                }
                cfg_req = Request(
                    "https://meity-auth.ulcacontrib.org/ulca/apis/v0/model/getModelsPipeline",
                    data=json.dumps(cfg_payload).encode("utf-8"),
                    headers={
                        "Content-Type": "application/json",
                        "userID": user_id,
                        "ulcaApiKey": ulca_key,
                    },
                    method="POST",
                )
                with urlopen(cfg_req, timeout=10) as resp:
                    cfg_data = json.loads(resp.read().decode("utf-8"))

                service_id = cfg_data["pipelineResponseConfig"][0]["config"][0]["serviceId"]
                endpoint = cfg_data["pipelineInferenceAPIEndPoint"]["callbackUrl"]
                key_name = cfg_data["pipelineInferenceAPIEndPoint"]["inferenceApiKey"]["name"]
                key_val = cfg_data["pipelineInferenceAPIEndPoint"]["inferenceApiKey"].get("value") or inference_key
                pipe_cfg = {
                    "service_id": service_id,
                    "endpoint": endpoint,
                    "key_name": key_name,
                    "key_val": key_val,
                }
                _BHASHINI_PIPELINE_CACHE[lang_code] = pipe_cfg

            comp_payload = {
                "pipelineTasks": [
                    {
                        "taskType": "tts",
                        "config": {
                            "language": {"sourceLanguage": lang_code},
                            "serviceId": pipe_cfg["service_id"],
                            "gender": "female",
                            "samplingRate": 22050,
                        },
                    }
                ],
                "inputData": {"input": [{"source": clean}]},
            }
            comp_req = Request(
                pipe_cfg["endpoint"],
                data=json.dumps(comp_payload).encode("utf-8"),
                headers={
                    "Content-Type": "application/json",
                    pipe_cfg["key_name"]: pipe_cfg["key_val"],
                },
                method="POST",
            )
            with urlopen(comp_req, timeout=14) as resp:
                comp_data = json.loads(resp.read().decode("utf-8"))
            audio_b64 = comp_data["pipelineResponse"][0]["audio"][0]["audioContent"]
            if audio_b64:
                return base64.b64decode(audio_b64), lang_code
        except Exception:
            continue
    return None, ""


def _pcm_to_wav_bytes(pcm_bytes: bytes, sample_rate: int = 24000) -> bytes:
    """Wraps raw 16-bit mono PCM audio bytes into a standard playable RIFF/WAV file."""
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(pcm_bytes)
    return buf.getvalue()


def synthesize_gemini_tts(plain_text: str, dialect: str = "hindi") -> tuple[bytes | None, str]:
    """
    Synthesizes dialect-authentic speech via Gemini TTS (`gemini-2.5-flash-preview-tts`,
    free tier with existing GEMINI_API_KEY). Supports natural Bhojpuri, Maithili, Hindi,
    and Indian English style instructions, returning playable WAV/MP3 bytes.
    """
    api_key = _clean_env("GEMINI_API_KEY")
    clean = re.sub(r"<[^>]+>", " ", plain_text or "")
    clean = re.sub(r"\s+", " ", clean).strip()
    if not (api_key and clean):
        return None, ""

    d = (dialect or "hindi").lower()
    style_prefix = {
        "bhojpuri": (
            "Read the following advisory aloud in a warm, realistic, natural native Bihar Bhojpuri "
            "speaking voice with authentic Bhojpuri accent, rhythm, and pronunciation (do not neutralize into standard Hindi): "
        ),
        "maithili": (
            "Read the following advisory aloud in a warm, realistic, natural native Mithila Maithili "
            "speaking voice with authentic Maithili accent, cadence, and pronunciation (do not neutralize into standard Hindi): "
        ),
        "english": (
            "Read the following advisory aloud in a warm, clear, realistic Indian English voice "
            "with natural conversational pacing: "
        ),
        "hindi": (
            "Read the following advisory aloud in a warm, clear, realistic North Indian Hindi voice "
            "with natural conversational pauses: "
        ),
    }.get(
        d,
        "Read the following advisory aloud in a warm, clear, realistic North Indian Hindi voice "
        "with natural conversational pauses: ",
    )

    tts_env = _clean_env("GEMINI_TTS_MODEL")
    tts_candidates = []
    if tts_env:
        tts_candidates.append(tts_env)
    for m in ("gemini-3.8-flash-tts", "gemini-2.5-flash-preview-tts", "gemini-3.1-flash-tts-preview"):
        if m not in tts_candidates:
            tts_candidates.append(m)

    voice_name = _clean_env("GEMINI_TTS_VOICE") or "Kore"
    payload = {
        "contents": [{"parts": [{"text": f"{style_prefix}{clean}"}]}],
        "generationConfig": {
            "responseModalities": ["AUDIO"],
            "speechConfig": {
                "voiceConfig": {
                    "prebuiltVoiceConfig": {"voiceName": voice_name},
                }
            },
        },
    }
    encoded_payload = json.dumps(payload).encode("utf-8")
    for tts_model in tts_candidates:
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{tts_model}:generateContent?key={api_key}"
        req = Request(
            url,
            data=encoded_payload,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        try:
            with urlopen(req, timeout=18) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            parts = data.get("candidates", [{}])[0].get("content", {}).get("parts", [])
            inline = next((p.get("inlineData") or p.get("inline_data") for p in parts if p.get("inlineData") or p.get("inline_data")), None)
            if not inline or not inline.get("data"):
                continue
            raw_bytes = base64.b64decode(inline["data"])
            mime = (inline.get("mimeType") or inline.get("mime_type") or "").lower()
            if raw_bytes[:4] == b"RIFF" or raw_bytes[:3] == b"ID3" or "mp3" in mime or "wav" in mime:
                return raw_bytes, voice_name
            rate_match = re.search(r"rate=(\d+)", mime)
            sample_rate = int(rate_match.group(1)) if rate_match else 24000
            return _pcm_to_wav_bytes(raw_bytes, sample_rate=sample_rate), voice_name
        except Exception:
            continue
    return None, ""


def synthesize_edge_tts_mp3(plain_text: str, dialect: str = "hindi") -> tuple[bytes | None, str]:
    """
    Free, keyless Microsoft Edge Neural TTS (`hi-IN-SwaraNeural` / `en-IN-NeerjaNeural`).
    Produces smooth MP3 audio suitable for Hindi, Bhojpuri/Maithili Devanagari, and Indian English.
    """
    clean = re.sub(r"<[^>]+>", " ", plain_text or "")
    clean = re.sub(r"\s+", " ", clean).strip()
    if not clean:
        return None, ""
    voice = "en-IN-NeerjaNeural" if (dialect or "").lower() == "english" else "hi-IN-SwaraNeural"
    try:
        import edge_tts

        async def _collect() -> bytes:
            comm = edge_tts.Communicate(clean, voice)
            out = bytearray()
            async for chunk in comm.stream():
                if chunk.get("type") == "audio" and chunk.get("data"):
                    out.extend(chunk["data"])
            return bytes(out)

        try:
            audio_bytes = asyncio.run(_collect())
        except RuntimeError:
            # If called inside an already-running event loop, execute in a worker thread
            import concurrent.futures

            with concurrent.futures.ThreadPoolExecutor(max_workers=1) as ex:
                audio_bytes = ex.submit(lambda: asyncio.run(_collect())).result(timeout=15)

        return (audio_bytes, voice) if audio_bytes else (None, "")
    except Exception:
        return None, ""


def synthesize_gtts_mp3(plain_text: str, lang: str = "hi", dialect: str | None = None) -> bytes | None:
    """Synthesizes MP3 audio bytes via gTTS (supports 'en' for English and 'hi' for Hindi/Devanagari)."""
    clean = re.sub(r"<[^>]+>", " ", plain_text or "")
    clean = re.sub(r"\s+", " ", clean).strip()
    if not clean:
        return None
    target_lang = "en" if (dialect or "").lower() == "english" or lang == "en" else "hi"
    try:
        from gtts import gTTS

        buf = io.BytesIO()
        tts = gTTS(text=clean, lang=target_lang, tld="co.in")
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


def synthesize_neural_tts(plain_text: str, dialect: str = "hindi") -> dict:
    """
    On-demand realistic neural TTS for Crop Advisory, Fasal Salah Chat, and Leaf Check:
      1. Google Gemini TTS (native accent for Hindi, Bhojpuri, Maithili, Indian English)
      2. Microsoft Edge Neural TTS (hi-IN-SwaraNeural / en-IN-NeerjaNeural)
      3. gTTS MP3 fallback
    """
    clean = re.sub(r"<[^>]+>", " ", plain_text or "")
    clean = re.sub(r"\s+", " ", clean).strip()[:1200]
    norm_dialect = (dialect or "hindi").strip().lower()
    if not clean:
        return {"audio_base64": "", "content_type": "audio/mpeg", "voice": "", "provider": "none"}

    cache_key = hashlib.sha256(f"{norm_dialect}::{clean}".encode("utf-8")).hexdigest()[:24]
    if cache_key in _ON_DEMAND_TTS_CACHE:
        return _ON_DEMAND_TTS_CACHE[cache_key]

    audio_bytes: bytes | None = None
    voice = ""
    provider = "none"

    g_bytes, g_voice = synthesize_gemini_tts(clean, dialect=norm_dialect)
    if g_bytes:
        audio_bytes, voice, provider = g_bytes, g_voice, "gemini_tts"

    if not audio_bytes:
        e_bytes, e_voice = synthesize_edge_tts_mp3(clean, dialect=norm_dialect)
        if e_bytes:
            audio_bytes, voice, provider = e_bytes, e_voice, "edge_tts"

    if not audio_bytes:
        gt_bytes = synthesize_gtts_mp3(clean, dialect=norm_dialect)
        if gt_bytes:
            audio_bytes, voice, provider = gt_bytes, "gtts", "gtts"

    if not audio_bytes:
        return {"audio_base64": "", "content_type": "audio/mpeg", "voice": "", "provider": "none"}

    content_type = detect_audio_content_type(audio_bytes)
    result = {
        "audio_base64": base64.b64encode(audio_bytes).decode("ascii"),
        "content_type": content_type,
        "voice": voice,
        "provider": provider,
        "dialect": norm_dialect,
    }
    if len(_ON_DEMAND_TTS_CACHE) > 64:
        _ON_DEMAND_TTS_CACHE.clear()
    _ON_DEMAND_TTS_CACHE[cache_key] = result
    return result
