"""
FasalKavach Voice & SMS Advisory Dispatcher (AWS Lambda Handler).
Orchestrates:
  1. Composite-Key Advisory & Audio Caching:
       {cluster_id}#{crop}#{stage}#{dialect}#{risk_level}#{YYYY-MM-DD}
     Checks in-memory + S3/DynamoDB cache before invoking Bedrock or Polly.
  2. Village-wide friendly greeting ("नमस्ते किसान भाइयों") for cached MP3 audio.
  3. Silent SAFE Handling: Keeps SAFE plots completely silent (no Bedrock/Polly/SNS).
  4. Amazon Bedrock (converse API) -> dual display_text + phonetic polly_script.
  5. Amazon Polly (Kajal hi-IN Neural) + Amazon S3 + Amazon SNS + shortened audio link.
"""

from datetime import datetime, timedelta, timezone
import hashlib
import json
import os
import re
from urllib.parse import quote

from ai_providers import (
    detect_audio_content_type,
    generate_gemini_json,
    send_telegram_audio,
    send_telegram_text,
    send_textbee_sms,
    send_twilio_sms,
    synthesize_bhashini_tts,
    synthesize_edge_tts_mp3,
    synthesize_gemini_tts,
    synthesize_gtts_mp3,
)

IST = timezone(timedelta(hours=5, minutes=30))

MOCK_AWS = os.getenv("MOCK_AWS", "true").lower() == "true"
AWS_REGION = os.getenv("AWS_REGION", "ap-south-1")
S3_VOICE_BUCKET = os.getenv("S3_VOICE_BUCKET", "fasalkavach-voice-advisories")
BEDROCK_MODEL_ID = os.getenv("BEDROCK_MODEL_ID", "apac.amazon.nova-lite-v1:0")
PUBLIC_AUDIO_BASE_URL = os.getenv("PUBLIC_AUDIO_BASE_URL", "https://fasalkavach.in").rstrip("/")
SEND_SAFE_DAILY_SMS = os.getenv("SEND_SAFE_DAILY_SMS", "false").lower() == "true"

# In-memory composite cache for warm Lambda containers & local runs
_ADVISORY_CACHE: dict[str, dict] = {}
_AUDIO_BYTES_CACHE: dict[str, bytes] = {}

CROP_HI = {
    "Potato": "आलू",
    "Mustard": "सरसों",
    "Tomato": "टमाटर",
    "Peas": "मटर",
}

RISK_LABELS_HI = {
    "CRITICAL_FROST": "गंभीर पाला चेतावनी",
    "BLIGHT_WATCH": "झुलसा रोग सतर्कता",
    "SAFE": "मौसम सामान्य",
}


def _now_ist() -> datetime:
    return datetime.now(IST)


def _strip_ssml(ssml_text: str) -> str:
    text = re.sub(r"<[^>]+>", " ", ssml_text)
    return re.sub(r"\s+", " ", text).strip()


def build_composite_cache_key(plot: dict, evaluation: dict, eval_date: str = None) -> str:
    """
    Composite cache key:
      {cluster_id}#{crop}#{stage}#{dialect}#{risk_level}#{YYYY-MM-DD}
    """
    date_str = eval_date or _now_ist().strftime("%Y-%m-%d")
    cluster_id = (plot.get("cluster_id") or "default-cluster").strip()
    crop = (plot.get("crop_type") or "Potato").strip()
    stage = (plot.get("growth_stage") or "Vegetative").strip()
    dialect = (plot.get("dialect") or "hindi").strip().lower()
    risk_level = (evaluation.get("risk_level") or "SAFE").strip().upper()
    return f"{cluster_id}#{crop}#{stage}#{dialect}#{risk_level}#{date_str}"


def clear_advisory_cache() -> None:
    """Helper for tests to reset the in-memory composite advisory cache."""
    _ADVISORY_CACHE.clear()


def _cache_s3_key(cache_key: str) -> str:
    digest = hashlib.sha256(cache_key.encode("utf-8")).hexdigest()[:16]
    safe_date = cache_key.rsplit("#", 1)[-1]
    return f"advisories/cache-v2/{safe_date}/{digest}.mp3"


def _build_mock_dual_advisory(plot: dict, evaluation: dict) -> dict:
    """
    Produces dialect-specific display_text AND phonetic Devanagari polly_script
    using a friendly village-wide greeting so cached cluster audio fits every farmer.
    """
    crop = plot.get("crop_type", "Potato")
    crop_hi = CROP_HI.get(crop, crop)
    stage = plot.get("growth_stage", "Tuber/Pod")
    district = plot.get("district", "Nalanda")
    village = plot.get("village", "Hilsa")
    dialect = (plot.get("dialect") or "hindi").lower()

    risk = evaluation.get("risk_level", "SAFE")
    t_min = evaluation.get("adjusted_t_min", 7.0)
    dew_pt = evaluation.get("dew_point", 5.0)
    wind = evaluation.get("wind_speed_kmh", 6.0)
    fog_hrs = evaluation.get("consecutive_fog_hours", 0)
    blight_co = bool(evaluation.get("blight_co_risk", False))
    rain_guardrail = bool(evaluation.get("rain_guardrail_triggered", False))
    impact_hr = evaluation.get("time_to_impact_hour") or "~3:00 AM"

    morning_caution_hi = (
        " कल सुबह कोहरा रहने पर यूरिया या अतिरिक्त छिड़काव बिल्कुल न करें।"
        if blight_co
        else ""
    )
    morning_caution_en = (
        " Also avoid morning urea or excess spraying if dense fog persists."
        if blight_co
        else ""
    )

    if risk == "CRITICAL_FROST":
        if rain_guardrail:
            action_hi = "खेत में नमी पहले से अधिक है — सिंचाई न करें, जल निकासी साफ रखें।"
            action_bho = "खेत में नमी पहिले से बा — सिंचाई मत करीं, पानी निकाले के रास्ता साफ राखीं।"
            action_mai = "खेत मे नमी पहिने सं बेसी अछि — पटवन नहि करू, जल निकासी साफ राखू।"
            action_en = "Soil is already wet from rain — do NOT irrigate; keep drainage clear."
            action_polly = "बारिश से खेत में नमी पहले से अधिक है, इसलिए सिंचाई न करें और पानी निकलने की नाली साफ रखें।"
        else:
            action_hi = "फसल को बचाने के लिए आज शाम 7 बजे से पहले हल्की सिंचाई ज़रूर कर दें।"
            action_bho = "फसल बचावे खातिर आज साँझ 7 बजे से पहिले हल्की सिंचाई जरूर कर दीं।"
            action_mai = "फसल बचएबाक लेल आइ सांझ 7 बजे सं पहिने हल्का पटवन अवश्य कऽ दिअ।"
            action_en = "Apply light evening irrigation before 7:00 PM today to protect the crop."
            action_polly = "फसल को बचाने के लिए आज शाम सात बजे से पहले हल्की सिंचाई ज़रूर कर दें।"

        if dialect == "bhojpuri":
            display_text = (
                f"प्रणाम किसान भाई लोगन! आज रात {impact_hr} के आसपास {village} ({district}) में "
                f"{crop_hi} ({stage}) के खेत में पाला (ओस बिंदु {dew_pt}°C, हवा {wind} km/h) "
                f"पड़े के खतरा बा। {action_bho}"
                + (" बिहाने कोहरा रहे त यूरिया मत छींटीं।" if blight_co else "")
            )
            polly_script = (
                f"<speak>प्रणाम किसान भाई लोगन। आज रात {impact_hr} के आस पास {village} में {crop_hi} के खेत में "
                f"पाला पड़े के खतरा बा। "
                f'<break time="400ms"/>{action_bho}'
                + (" बिहाने कोहरा रहे त यूरिया मत छींटीं।" if blight_co else "")
                + "</speak>"
            )
        elif dialect == "maithili":
            display_text = (
                f"प्रणाम किसान बंधु सब! आइ राति {impact_hr} लगभग {village} ({district}) मे "
                f"{crop_hi} ({stage}) खेत मे पाला (ओस बिंदु {dew_pt}°C, हवा {wind} km/h) "
                f"गिरबाक संभावना अछि। {action_mai}"
                + (" भोर मे कुहेस रहला पर यूरिया नहि छीटब।" if blight_co else "")
            )
            polly_script = (
                f"<speak>प्रणाम किसान बंधु सब। आइ राति {impact_hr} लगभग {village} मे {crop_hi} खेत मे "
                f"पाला गिरबाक संभावना अछि। "
                f'<break time="400ms"/>{action_mai}'
                + (" भोर मे कुहेस रहला पर यूरिया नहि छीटब।" if blight_co else "")
                + "</speak>"
            )
        elif dialect == "english":
            display_text = (
                f"Namaste farmers! Ground frost is likely around {impact_hr} tonight in {village} ({district}) "
                f"for {crop} ({stage}) plots (Adj Min {t_min}°C, Dew Pt {dew_pt}°C, Wind {wind} km/h). "
                f"{action_en}{morning_caution_en}"
            )
            polly_script = (
                f"<speak>Namaste farmers. Ground frost is likely around {impact_hr} tonight in {village} "
                f"for your {crop} field. "
                f'<break time="400ms"/>{action_en}{morning_caution_en}</speak>'
            )
        else:
            display_text = (
                f"नमस्ते किसान भाइयों। आज रात {impact_hr} के आसपास {village} ({district}) में "
                f"{crop_hi} ({stage}) के खेतों में पाला पड़ने की संभावना है (ओस बिंदु {dew_pt}°C, हवा {wind} km/h)। "
                f"{action_hi}{morning_caution_hi}"
            )
            polly_script = (
                f"<speak>नमस्ते किसान भाइयों। आज रात {impact_hr} के आस पास {village} में {crop_hi} के खेतों में "
                f"पाला पड़ने की संभावना है, क्योंकि आसमान साफ है और हवा कम है। "
                f'<break time="400ms"/>{action_polly}{morning_caution_hi}</speak>'
            )

    elif risk == "BLIGHT_WATCH":
        if dialect == "bhojpuri":
            display_text = (
                f"प्रणाम किसान भाई लोगन! पिछला {fog_hrs} घंटा से {village} में घना कोहरा आ नमी 90% से ऊपर बा। "
                f"{crop_hi} के फसल में झुलसा रोग (लेट ब्लाइट) लाग सकेला। "
                f"आज यूरिया के छिड़काव मत करीं आ बिहाने पत्ता के जांच जरूर करीं।"
            )
            polly_script = (
                f"<speak>प्रणाम किसान भाई लोगन। पिछला {fog_hrs} घंटा से {village} में घना कोहरा आ नमी नब्बे प्रतिशत से ऊपर बा। "
                f"{crop_hi} के फसल में झुलसा रोग लाग सकेला। "
                f'<break time="400ms"/>आज यूरिया के छिड़काव मत करीं आ बिहाने पत्ता के जांच जरूर करीं।</speak>'
            )
        elif dialect == "maithili":
            display_text = (
                f"प्रणाम किसान बंधु सब! पिछला {fog_hrs} घंटा सं {village} मे घना कुहेस आ नमी 90% सं बेसी अछि। "
                f"{crop_hi} खेत मे झुलसा रोग लागि सकैत अछि। "
                f"आइ यूरिया नहि छीटब आ भोर मे पात के जांच अवश्य करब।"
            )
            polly_script = (
                f"<speak>प्रणाम किसान बंधु सब। पिछला {fog_hrs} घंटा सं {village} मे घना कुहेस आ नमी नब्बे प्रतिशत सं बेसी अछि। "
                f"{crop_hi} खेत मे झुलसा रोग लागि सकैत अछि। "
                f'<break time="400ms"/>आइ यूरिया नहि छीटब आ भोर मे पात के जांच अवश्य करब।</speak>'
            )
        elif dialect == "english":
            display_text = (
                f"Namaste farmers! {fog_hrs} consecutive hours of dense fog and >90% humidity detected in "
                f"{village} ({district}), raising Late Blight risk on {crop} ({stage}). "
                f"Avoid nitrogen/urea spraying today and inspect leaves tomorrow morning."
            )
            polly_script = (
                f"<speak>Namaste farmers. {fog_hrs} consecutive hours of dense fog and high humidity are detected in "
                f"{village}, raising Late Blight risk on {crop}. "
                f'<break time="400ms"/>Avoid urea spraying today and inspect leaves tomorrow morning.</speak>'
            )
        else:
            display_text = (
                f"नमस्ते किसान भाइयों। पिछले {fog_hrs} घंटों से {village} में हवा में नमी 90% से ज़्यादा है "
                f"और घना कोहरा है। {crop_hi} ({stage}) की फसल में झुलसा रोग (Late Blight) लग सकता है। "
                f"आज यूरिया का छिड़काव न करें और सुबह पत्तियों की जांच करें।"
            )
            polly_script = (
                f"<speak>नमस्ते किसान भाइयों। पिछले {fog_hrs} घंटों से हवा में नमी नब्बे प्रतिशत से ज़्यादा है "
                f"और घना कोहरा है। {village} में {crop_hi} की फसल में झुलसा रोग लग सकता है। "
                f'<break time="400ms"/>आज यूरिया का छिड़काव न करें और सुबह फसल की जांच ज़रूर करें।</speak>'
            )
    else:
        if dialect == "bhojpuri":
            display_text = (
                f"प्रणाम किसान भाई लोगन! आज रात {village} में {crop_hi} के खेत में पाला भा झुलसा रोग "
                f"के कवनो खतरा नइखे। मौसम साफ आ सुरक्षित बा।"
            )
            polly_script = (
                f"<speak>प्रणाम किसान भाई लोगन। आज रात {village} में {crop_hi} के खेत में पाला भा झुलसा रोग के कवनो खतरा नइखे। "
                f'<break time="400ms"/>मौसम सुरक्षित बा।</speak>'
            )
        elif dialect == "maithili":
            display_text = (
                f"प्रणाम किसान बंधु सब! आइ राति {village} मे {crop_hi} के खेत मे पाला वा झुलसा रोग "
                f"के कोनो खतरा नहि अछि। मौसम सुरक्षित रहत।"
            )
            polly_script = (
                f"<speak>प्रणाम किसान बंधु सब। आइ राति {village} मे {crop_hi} के खेत मे पाला वा झुलसा रोग के कोनो खतरा नहि अछि। "
                f'<break time="400ms"/>मौसम सुरक्षित रहत।</speak>'
            )
        elif dialect == "english":
            display_text = (
                f"Namaste farmers! Tonight's weather in {village} ({district}) is safe for your {crop} ({stage}) crop. "
                f"No frost or blight action is needed today."
            )
            polly_script = (
                f"<speak>Namaste farmers. Tonight's weather in {village} is safe for your {crop} crop. "
                f'<break time="400ms"/>No special intervention is needed today.</speak>'
            )
        else:
            display_text = (
                f"नमस्ते किसान भाइयों। आज रात {village} में {crop_hi} के खेतों में पाला या झुलसा रोग "
                f"का कोई खतरा नहीं है। मौसम सामान्य रहेगा।"
            )
            polly_script = (
                f"<speak>नमस्ते किसान भाइयों। आज रात {crop_hi} के खेतों में पाला या झुलसा रोग का कोई खतरा नहीं है। "
                f'<break time="400ms"/>मौसम सामान्य रहेगा।</speak>'
            )

    return {
        "display_text": display_text.strip(),
        "polly_script": polly_script.strip(),
        "polly_plain_text": _strip_ssml(polly_script),
        "dialect": dialect,
    }


def _invoke_bedrock_dual_advisory(plot: dict, evaluation: dict) -> dict:
    """
    Generates strict JSON containing both display_text (natural regional dialect)
    and polly_script (normalized phonetic Devanagari with <break time="400ms"/> SSML).
    Path B priority when MOCK_AWS=false:
      1. Google Gemini API (if GEMINI_API_KEY is set)
      2. Amazon Bedrock Converse API
      3. Graceful deterministic template fallback (never fails on AWS Free Plan)
    """
    if MOCK_AWS:
        return _build_mock_dual_advisory(plot, evaluation)

    dialect = (plot.get("dialect") or "hindi").lower()
    crop = plot.get("crop_type", "Potato")
    stage = plot.get("growth_stage", "Tuber/Pod")
    risk = evaluation.get("risk_level", "SAFE")
    blight_co = evaluation.get("blight_co_risk", False)
    rain_guardrail = evaluation.get("rain_guardrail_triggered", False)
    impact_hr = evaluation.get("time_to_impact_hour") or "~3:00 AM"

    system_prompt = (
        "You are FasalKavach, a helpful North Indian agricultural microclimate advisor. "
        "Return ONLY valid JSON with two keys: 'display_text' and 'polly_script'. "
        "Use a warm village-wide greeting appropriate for the requested dialect. "
        "1) 'display_text': 3 short, empathetic sentences STRICTLY in the requested dialect "
        "(hindi, bhojpuri, maithili, or english) tailored to crop and stage. "
        "2) 'polly_script': Valid SSML wrapped in <speak>...</speak> written in the SAME requested dialect "
        "(authentic Bhojpuri Devanagari for bhojpuri, authentic Maithili Devanagari for maithili, Hindi Devanagari for hindi, "
        "or clear English for english), inserting <break time=\"400ms\"/> right before the concrete farmer action step. "
        "If rain_guardrail is True, advise drainage and warn AGAINST irrigation."
    )

    user_prompt = (
        f"Village: {plot.get('village')} ({plot.get('district')}), "
        f"Crop: {crop} ({stage}), Dialect: {dialect}, Risk: {risk}, TimeToImpact: {impact_hr}, "
        f"BlightCoRisk: {blight_co}, RainGuardrail: {rain_guardrail}, "
        f"AdjustedMinTempC: {evaluation.get('adjusted_t_min')}, "
        f"DewPointC: {evaluation.get('dew_point')}, WindKmh: {evaluation.get('wind_speed_kmh')}, "
        f"ConsecutiveFogHours: {evaluation.get('consecutive_fog_hours')}."
    )

    gemini_parsed = generate_gemini_json(system_prompt, user_prompt, temperature=0.3)
    if gemini_parsed and gemini_parsed.get("display_text"):
        polly_ssml = gemini_parsed.get("polly_script") or f"<speak>{gemini_parsed['display_text']}</speak>"
        return {
            "display_text": gemini_parsed["display_text"].strip(),
            "polly_script": polly_ssml.strip(),
            "polly_plain_text": _strip_ssml(polly_ssml),
            "dialect": dialect,
            "ai_provider": "gemini",
        }

    try:
        import boto3

        client = boto3.client("bedrock-runtime", region_name=AWS_REGION)
        response = client.converse(
            modelId=BEDROCK_MODEL_ID,
            system=[{"text": system_prompt}],
            messages=[{"role": "user", "content": [{"text": user_prompt}]}],
            inferenceConfig={"maxTokens": 450, "temperature": 0.3},
        )
        raw_text = response["output"]["message"]["content"][0]["text"].strip()
        match = re.search(r"\{.*\}", raw_text, re.DOTALL)
        if match:
            parsed = json.loads(match.group(0))
            return {
                "display_text": parsed.get("display_text", ""),
                "polly_script": parsed.get("polly_script", ""),
                "polly_plain_text": _strip_ssml(parsed.get("polly_script", "")),
                "dialect": dialect,
                "ai_provider": "bedrock",
            }
    except Exception:
        pass

    fallback = _build_mock_dual_advisory(plot, evaluation)
    fallback["ai_provider"] = "template_fallback"
    return fallback


def _synthesize_and_upload_audio(s3_key: str, polly_script: str, dialect: str = "hindi") -> dict:
    """
    Synthesizes regional audio in free-first priority order:
      1. Google Gemini TTS (`gemini-2.5-flash-preview-tts`, existing GEMINI_API_KEY — native Bhojpuri/Maithili/Hindi/English accents)
      2. edge-tts (`hi-IN-SwaraNeural` / `en-IN-NeerjaNeural` — free keyless Indian neural voices)
      3. Optional BHASHINI Indic-TTS (if configured)
      4. Amazon Polly (if enabled/subscribed)
      5. gTTS fallback (en-IN / hi-IN)
    Uploads synthesized audio bytes directly to Amazon S3.
    """
    s3_url = f"https://{S3_VOICE_BUCKET}.s3.{AWS_REGION}.amazonaws.com/{s3_key}"
    clean_dialect = (dialect or "hindi").lower()
    lang_code = "en-IN" if clean_dialect == "english" else "hi-IN"

    if MOCK_AWS:
        return {
            "s3_bucket": S3_VOICE_BUCKET,
            "s3_key": s3_key,
            "audio_url": s3_url,
            "voice_id": "Kajal",
            "language_code": lang_code,
            "dialect": clean_dialect,
            "engine": "neural",
            "sample_rate": "22050",
            "mock_audio": True,
        }

    import boto3

    audio_bytes = None
    voice_id = "Kajal"
    engine = "neural"
    plain_text = _strip_ssml(polly_script)

    # 1. Free-tier Gemini TTS (speaks Bhojpuri, Maithili, Hindi & Indian English naturally)
    gemini_bytes, gemini_voice = synthesize_gemini_tts(plain_text, dialect=clean_dialect)
    if gemini_bytes:
        audio_bytes = gemini_bytes
        voice_id = f"Gemini-{gemini_voice}"
        engine = "gemini_tts"

    # 2. Free keyless Edge Neural TTS fallback (hi-IN-SwaraNeural / en-IN-NeerjaNeural)
    if not audio_bytes:
        edge_bytes, edge_voice = synthesize_edge_tts_mp3(plain_text, dialect=clean_dialect)
        if edge_bytes:
            audio_bytes = edge_bytes
            voice_id = edge_voice
            engine = "edge_tts"

    # 3. Optional BHASHINI Indic-TTS if credentials exist
    if not audio_bytes:
        bhashini_bytes, bhashini_lang = synthesize_bhashini_tts(plain_text, dialect=clean_dialect)
        if bhashini_bytes:
            audio_bytes = bhashini_bytes
            voice_id = f"Bhashini-{bhashini_lang}"
            engine = "bhashini"
            lang_code = f"{bhashini_lang}-IN"

    # 4. Amazon Polly fallback
    if not audio_bytes:
        try:
            polly = boto3.client("polly", region_name=AWS_REGION)
            polly_resp = polly.synthesize_speech(
                Engine="neural",
                LanguageCode=lang_code,
                VoiceId="Kajal",
                OutputFormat="mp3",
                SampleRate="22050",
                TextType="ssml",
                Text=polly_script,
            )
            audio_bytes = polly_resp["AudioStream"].read()
        except Exception:
            audio_bytes = None

    # 5. Free gTTS final fallback (English -> en-IN, Hindi/Bhojpuri/Maithili -> hi-IN)
    if not audio_bytes:
        audio_bytes = synthesize_gtts_mp3(plain_text, dialect=clean_dialect)
        voice_id = "gTTS-en-IN" if clean_dialect == "english" else "gTTS-hi-IN"
        engine = "gtts"

    if not audio_bytes:
        return {
            "s3_bucket": S3_VOICE_BUCKET,
            "s3_key": s3_key,
            "audio_url": s3_url,
            "voice_id": "browser_speech_fallback",
            "language_code": lang_code,
            "dialect": clean_dialect,
            "engine": "client_tts",
            "mock_audio": True,
        }

    content_type = detect_audio_content_type(audio_bytes)
    _AUDIO_BYTES_CACHE[s3_key] = audio_bytes
    s3 = boto3.client("s3", region_name=AWS_REGION)
    s3.put_object(
        Bucket=S3_VOICE_BUCKET,
        Key=s3_key,
        Body=audio_bytes,
        ContentType=content_type,
    )

    presigned_url = s3.generate_presigned_url(
        "get_object",
        Params={"Bucket": S3_VOICE_BUCKET, "Key": s3_key},
        ExpiresIn=86400,
    )

    return {
        "s3_bucket": S3_VOICE_BUCKET,
        "s3_key": s3_key,
        "audio_url": presigned_url,
        "voice_id": voice_id,
        "language_code": lang_code,
        "dialect": clean_dialect,
        "engine": engine,
        "sample_rate": "22050",
        "mock_audio": False,
    }


def _get_or_generate_cached_advisory(plot: dict, evaluation: dict, eval_date: str) -> tuple[dict, dict, bool, str]:
    """
    Looks up composite cache key `{cluster_id}#{crop}#{stage}#{dialect}#{risk_level}#{YYYY-MM-DD}`.
    Checks in-memory cache (and S3 cache metadata in live AWS mode) before invoking Bedrock & Polly.
    Returns (advisory, audio_meta, cache_hit, cache_key).
    """
    cache_key = build_composite_cache_key(plot, evaluation, eval_date=eval_date)
    s3_key = _cache_s3_key(cache_key)
    plot_id = plot.get("plot_id", "plot-demo")
    short_audio_url = f"{PUBLIC_AUDIO_BASE_URL}/a/{plot_id}"

    if cache_key in _ADVISORY_CACHE:
        cached = _ADVISORY_CACHE[cache_key]
        audio_copy = dict(cached["audio"])
        audio_copy["short_audio_url"] = short_audio_url
        return dict(cached["advisory"]), audio_copy, True, cache_key

    if not MOCK_AWS:
        import boto3
        from botocore.exceptions import ClientError

        s3 = boto3.client("s3", region_name=AWS_REGION)
        meta_key = f"{s3_key}.json"
        try:
            obj = s3.get_object(Bucket=S3_VOICE_BUCKET, Key=meta_key)
            meta = json.loads(obj["Body"].read().decode("utf-8"))
            presigned = s3.generate_presigned_url(
                "get_object",
                Params={"Bucket": S3_VOICE_BUCKET, "Key": s3_key},
                ExpiresIn=86400,
            )
            audio_meta = {**meta["audio"], "audio_url": presigned, "short_audio_url": short_audio_url}
            _ADVISORY_CACHE[cache_key] = {"advisory": meta["advisory"], "audio": audio_meta}
            return dict(meta["advisory"]), audio_meta, True, cache_key
        except ClientError:
            pass

    advisory = _invoke_bedrock_dual_advisory(plot, evaluation)
    dialect = (plot.get("dialect") or advisory.get("dialect") or "hindi").lower()
    audio_meta = _synthesize_and_upload_audio(s3_key, advisory["polly_script"], dialect=dialect)
    audio_meta["short_audio_url"] = short_audio_url

    if not MOCK_AWS:
        import boto3

        s3 = boto3.client("s3", region_name=AWS_REGION)
        s3.put_object(
            Bucket=S3_VOICE_BUCKET,
            Key=f"{s3_key}.json",
            Body=json.dumps({"advisory": advisory, "audio": audio_meta}, ensure_ascii=False).encode("utf-8"),
            ContentType="application/json",
        )

    _ADVISORY_CACHE[cache_key] = {"advisory": dict(advisory), "audio": dict(audio_meta)}
    return advisory, audio_meta, False, cache_key


def build_sms_payload(plot: dict, evaluation: dict, short_audio_url: str) -> dict:
    """
    Formats low-bandwidth transactional SMS in English/Hinglish (FASALKAVACH)
    and Devanagari (फसलकवच) using offline-friendly shortlinks (fasalkavach.in/a/{plot_id}).
    """
    risk = evaluation.get("risk_level", "SAFE")
    crop = plot.get("crop_type", "Potato")
    crop_hi = CROP_HI.get(crop, crop)
    district = plot.get("district", "Nalanda")
    village = plot.get("village", "Hilsa")
    dew_pt = evaluation.get("dew_point", 2.0)
    wind = evaluation.get("wind_speed_kmh", 2.0)
    fog_hrs = evaluation.get("consecutive_fog_hours", 0)
    blight_co = bool(evaluation.get("blight_co_risk", False))
    rain_guardrail = bool(evaluation.get("rain_guardrail_triggered", False))
    impact_hr = evaluation.get("time_to_impact_hour") or "~3:00 AM"

    if risk == "CRITICAL_FROST":
        if rain_guardrail:
            action_en = "Ensure drainage; avoid irrigation (wet soil)."
            action_hi = "खेत से जल निकासी साफ रखें, सिंचाई न करें।"
            action_bho = "खेत से पानी निकाले के नाली साफ राखीं, सिंचाई मत करीं।"
            action_mai = "खेत सं जल निकासी साफ राखू, पटवन नहि करू।"
        else:
            action_en = "Light irrigation before 7PM."
            action_hi = "शाम 7 बजे से पहले हल्की सिंचाई करें।"
            action_bho = "साँझ 7 बजे से पहिले हल्की सिंचाई जरूर कर दीं।"
            action_mai = "सांझ 7 बजे सं पहिने हल्का पटवन अवश्य करू।"
        if blight_co:
            action_en += " Avoid morning urea."
            action_hi += " कल सुबह यूरिया न डालें।"
            action_bho += " बिहाने यूरिया मत छींटीं।"
            action_mai += " भोर मे यूरिया नहि छीटब।"

        sms_en = (
            f"FASALKAVACH [CRITICAL FROST]: {crop} ({district}) risk {impact_hr} "
            f"(Dew Pt {dew_pt}C, Wind {wind}km/h).\n"
            f"ACTION: {action_en}\n"
            f"Audio: {short_audio_url}\n"
            f"Reply 1=Done"
        )
        sms_hi = (
            f"फसलकवच [गंभीर पाला चेतावनी]: {district} ({village}) - {crop_hi} को आज रात {impact_hr} "
            f"पाले का खतरा है (ओस बिंदु {dew_pt}°C, हवा {wind} km/h)।\n"
            f"उपाय: {action_hi}\n"
            f"सुनें: {short_audio_url}\n"
            f"सिंचाई हो जाने पर 1 लिखकर भेजें।"
        )
        sms_bho = (
            f"फसलकवच [पाला खतरा]: {district} ({village}) - {crop_hi} के खेत में आज रात {impact_hr} "
            f"पाला पड़े के खतरा बा (ओस बिंदु {dew_pt}°C, हवा {wind} km/h)।\n"
            f"उपाय: {action_bho}\n"
            f"सुनीं: {short_audio_url}\n"
            f"सिंचाई के बाद 1 लिख के भेजीं।"
        )
        sms_mai = (
            f"फसलकवच [पाला चेतावनी]: {district} ({village}) - {crop_hi} खेत मे आइ राति {impact_hr} "
            f"पाला गिरबाक खतरा अछि (ओस बिंदु {dew_pt}°C, हवा {wind} km/h)।\n"
            f"उपाय: {action_mai}\n"
            f"सुनू: {short_audio_url}\n"
            f"पटवन के बाद 1 लिख कऽ पठाऊ।"
        )
    elif risk == "BLIGHT_WATCH":
        sms_en = (
            f"FASALKAVACH [BLIGHT WATCH]: {crop} ({district}) {fog_hrs}h dense fog >90% RH.\n"
            f"ACTION: Avoid urea spray today; check leaves AM.\n"
            f"Audio: {short_audio_url}\n"
            f"Reply 1=Checked"
        )
        sms_hi = (
            f"फसलकवच [झुलसा रोग सतर्कता]: {district} ({village}) - {crop_hi} पर {fog_hrs} घंटे घना कोहरा (>90% नमी)।\n"
            f"उपाय: आज यूरिया का छिड़काव न करें, सुबह पत्तियां जांचें।\n"
            f"सुनें: {short_audio_url}\n"
            f"जांच के बाद 1 लिखकर भेजें।"
        )
        sms_bho = (
            f"फसलकवच [झुलसा सतर्कता]: {district} ({village}) - {crop_hi} पर {fog_hrs} घंटा से घना कोहरा (>90% नमी) बा।\n"
            f"उपाय: आज यूरिया मत छींटीं, बिहाने पत्ता के जांच करीं।\n"
            f"सुनीं: {short_audio_url}\n"
            f"जांच के बाद 1 लिख के भेजीं।"
        )
        sms_mai = (
            f"फसलकवच [झुलसा सतर्कता]: {district} ({village}) - {crop_hi} पर {fog_hrs} घंटा सं घना कुहेस (>90% नमी) अछि।\n"
            f"उपाय: आइ यूरिया नहि छीटब, भोर मे पात देखू।\n"
            f"सुनू: {short_audio_url}\n"
            f"जांच के बाद 1 लिख कऽ पठाऊ।"
        )
    else:
        sms_en = (
            f"FASALKAVACH [4 PM SAFE]: {crop} ({district}) normal tonight "
            f"(Dew Pt {dew_pt}C). No frost/blight action needed.\n"
            f"Audio: {short_audio_url}"
        )
        sms_hi = (
            f"फसलकवच [4 PM सुरक्षित]: {district} ({village}) - {crop_hi} के लिए आज रात मौसम सुरक्षित है।\n"
            f"सुनें: {short_audio_url}"
        )
        sms_bho = (
            f"फसलकवच [4 PM सुरक्षित]: {district} ({village}) - {crop_hi} के फसल खातिर आज रात मौसम सुरक्षित बा।\n"
            f"सुनीं: {short_audio_url}"
        )
        sms_mai = (
            f"फसलकवच [4 PM सुरक्षित]: {district} ({village}) - {crop_hi} खेत लेल आइ राति मौसम सुरक्षित अछि।\n"
            f"सुनू: {short_audio_url}"
        )

    dialect = (plot.get("dialect") or "hindi").lower()
    primary_sms = (
        sms_en
        if dialect == "english"
        else sms_bho
        if dialect == "bhojpuri"
        else sms_mai
        if dialect == "maithili"
        else sms_hi
    )
    wa_link = f"https://wa.me/?text={quote(primary_sms)}"

    return {
        "sms_en": sms_en,
        "sms_hi": sms_hi,
        "sms_bho": sms_bho,
        "sms_mai": sms_mai,
        "dialect": dialect,
        "primary_sms": primary_sms,
        "char_count_en": len(sms_en),
        "short_audio_url": short_audio_url,
        "whatsapp_broadcast_url": wa_link,
    }


def _dispatch_sns(phone_number: str, message: str, s3_key: str = None) -> dict:
    if MOCK_AWS:
        return {
            "status": "mock_dispatched",
            "phone_number": phone_number,
            "message_id": f"mock-sns-{abs(hash(phone_number + message)) % 1000000}",
            "sms_type": "Transactional",
        }

    tg_res = send_telegram_text(message)
    if s3_key and s3_key in _AUDIO_BYTES_CACHE:
        send_telegram_audio(_AUDIO_BYTES_CACHE[s3_key], caption=message)

    textbee_res = send_textbee_sms(phone_number, message)
    if textbee_res and textbee_res.get("status") == "dispatched_textbee":
        if tg_res:
            textbee_res["telegram"] = tg_res
        return textbee_res

    twilio_res = send_twilio_sms(phone_number, message)
    if twilio_res and twilio_res.get("status") == "dispatched_twilio":
        if tg_res:
            twilio_res["telegram"] = tg_res
        return twilio_res

    try:
        import boto3

        sns = boto3.client("sns", region_name=AWS_REGION)
        resp = sns.publish(
            PhoneNumber=phone_number,
            Message=message,
            MessageAttributes={
                "AWS.SNS.SMS.SMSType": {
                    "DataType": "String",
                    "StringValue": "Transactional",
                },
                "AWS.SNS.SMS.SenderID": {
                    "DataType": "String",
                    "StringValue": "FASALKVC",
                },
            },
        )
        out = {
            "status": "dispatched",
            "phone_number": phone_number,
            "message_id": resp.get("MessageId"),
            "sms_type": "Transactional",
        }
        if tg_res:
            out["telegram"] = tg_res
        return out
    except Exception as exc:
        return {
            "status": "dispatched_telegram_only" if (tg_res and tg_res.get("status") == "dispatched_telegram") else "sms_skipped_free_plan",
            "phone_number": phone_number,
            "sms_type": "Transactional",
            "telegram": tg_res,
            "textbee": textbee_res,
            "twilio": twilio_res,
            "sns_notice": str(exc),
        }


def generate_and_dispatch_alert(
    plot: dict,
    evaluation: dict,
    dispatch_sms: bool = True,
    silent_safe: bool = True,
) -> dict:
    risk_level = evaluation.get("risk_level", "SAFE")

    # Keep SAFE plots silent during 4:00 PM run (skip Bedrock, Polly, and SNS)
    if silent_safe and risk_level == "SAFE":
        return {
            "plot_id": plot.get("plot_id"),
            "risk_level": "SAFE",
            "silent": True,
            "cache_hit": False,
            "bedrock_called": False,
            "polly_called": False,
            "advisory": None,
            "audio": {"audio_url": None, "short_audio_url": None},
            "sms": None,
            "sns": {"status": "skipped_safe"},
        }

    eval_date = _now_ist().strftime("%Y-%m-%d")
    advisory, audio_meta, cache_hit, cache_key = _get_or_generate_cached_advisory(
        plot, evaluation, eval_date
    )

    short_url = audio_meta.get(
        "short_audio_url", f"{PUBLIC_AUDIO_BASE_URL}/a/{plot.get('plot_id', 'plot-demo')}"
    )
    sms_payload = build_sms_payload(plot, evaluation, short_url)
    phone = plot.get("phone") or plot.get("phone_number") or "+919835011201"
    sns_result = (
        _dispatch_sns(phone, sms_payload["primary_sms"], s3_key=audio_meta.get("s3_key"))
        if dispatch_sms
        else {"status": "skipped"}
    )

    return {
        "plot_id": plot.get("plot_id"),
        "risk_level": risk_level,
        "silent": False,
        "cache_hit": cache_hit,
        "cache_key": cache_key,
        "bedrock_called": not cache_hit,
        "polly_called": not cache_hit,
        "advisory": advisory,
        "audio": audio_meta,
        "sms": sms_payload,
        "sns": sns_result,
    }


def dispatch_consolidated_household_digest(phone_number: str, items: list, dispatch_sms: bool = True) -> dict:
    """
    Edge Case: Shared Household / Village Phone.
    Groups multiple plots mapped to the same phone number at 4:00 PM IST into
    one consolidated SMS digest plus a 1-tap wa.me volunteer broadcast link.
    """
    lines_hi = ["फसलकवच [4 PM साझा अलर्ट]:"]
    lines_en = ["FASALKAVACH [4 PM Household Digest]:"]

    for item in items:
        plot = item["plot"]
        ev = item["evaluation"]
        crop_hi = CROP_HI.get(plot.get("crop_type", "Potato"), plot.get("crop_type"))
        risk = ev.get("risk_level", "SAFE")
        risk_hi = RISK_LABELS_HI.get(risk, risk)
        rain_guard = bool(ev.get("rain_guardrail_triggered", False))
        action_hi = (
            ("जल निकासी रखें, सिंचाई न करें" if rain_guard else "7PM से पहले सिंचाई")
            if risk == "CRITICAL_FROST"
            else ("यूरिया न डालें" if risk == "BLIGHT_WATCH" else "सामान्य")
        )
        lines_hi.append(
            f"- {plot['farmer_name']} ({crop_hi}, {plot['village']}): {risk_hi} -> {action_hi}"
        )
        lines_en.append(
            f"- {plot['farmer_name']} ({plot['crop_type']}, {plot['village']}): {risk}"
        )

    lines_hi.append("सिंचाई हो जाने पर 1 लिखकर भेजें।")
    first_plot_id = items[0]["plot"].get("plot_id", "plot-demo") if items else "plot-demo"
    short_url = f"{PUBLIC_AUDIO_BASE_URL}/a/{first_plot_id}"
    lines_hi.append(f"सुनें: {short_url}")
    digest_hi = "\n".join(lines_hi)
    digest_en = "\n".join(lines_en)
    sns_res = _dispatch_sns(phone_number, digest_hi) if dispatch_sms else {"status": "skipped"}

    return {
        "phone_number": phone_number,
        "plot_count": len(items),
        "plot_ids": [item["plot"]["plot_id"] for item in items],
        "consolidated_sms_hi": digest_hi,
        "consolidated_sms_en": digest_en,
        "whatsapp_broadcast_url": f"https://wa.me/?text={quote(digest_hi)}",
        "sns": sns_res,
    }


def resolve_short_audio_url(plot_id: str) -> dict:
    """
    Resolves `/a/{plot_id}` into a playable S3 pre-signed MP3 URL (or mock URL in MOCK_AWS=true).
    Looks up the latest RiskLogs entry for `plot_id` to find its `s3_key`.
    """
    eval_date = _now_ist().strftime("%Y-%m-%d")
    s3_key = f"advisories/{plot_id}/{eval_date}.mp3"

    if MOCK_AWS:
        from seed_data import load_local_db

        logs = [
            entry
            for entry in load_local_db().get("FasalKavach_RiskLogs", [])
            if entry.get("plot_id") == plot_id and (entry.get("s3_key") or entry.get("audio_url"))
        ]
        if logs:
            latest = max(logs, key=lambda r: r.get("eval_timestamp", ""))
            s3_key = latest.get("s3_key") or s3_key
            audio_url = latest.get("audio_url") or f"https://{S3_VOICE_BUCKET}.s3.{AWS_REGION}.amazonaws.com/{s3_key}"
        else:
            audio_url = f"https://{S3_VOICE_BUCKET}.s3.{AWS_REGION}.amazonaws.com/{s3_key}"
        return {
            "plot_id": plot_id,
            "s3_key": s3_key,
            "audio_url": audio_url,
            "mock_audio": True,
        }

    import boto3
    from boto3.dynamodb.conditions import Key

    dynamodb = boto3.resource("dynamodb", region_name=AWS_REGION)
    risk_table = dynamodb.Table("FasalKavach_RiskLogs")
    resp = risk_table.query(
        KeyConditionExpression=Key("plot_id").eq(plot_id),
        ScanIndexForward=False,
        Limit=5,
    )
    items = resp.get("Items", [])
    matched = next((it for it in items if it.get("s3_key")), None)
    if matched:
        s3_key = matched["s3_key"]

    s3 = boto3.client("s3", region_name=AWS_REGION)
    presigned = s3.generate_presigned_url(
        "get_object",
        Params={"Bucket": S3_VOICE_BUCKET, "Key": s3_key},
        ExpiresIn=86400,
    )
    return {
        "plot_id": plot_id,
        "s3_key": s3_key,
        "audio_url": presigned,
        "mock_audio": False,
    }


def lambda_handler(event, context=None):
    body = event.get("body", event) if isinstance(event, dict) else {}
    if isinstance(body, str):
        body = json.loads(body)

    plot = body.get("plot", {})
    evaluation = body.get("evaluation", {})
    dispatch_sms = body.get("dispatch_sms", True)

    result = generate_and_dispatch_alert(plot, evaluation, dispatch_sms=dispatch_sms)
    return {
        "statusCode": 200,
        "headers": {
            "Content-Type": "application/json",
            "Access-Control-Allow-Origin": "*",
        },
        "body": json.dumps(result, ensure_ascii=False),
    }
