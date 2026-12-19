"""
Fasal Salah Conversational Advisory Helper (Backend Lambda / Local Bridge).
Supports:
  - Multi-turn context tracking grounded in plot telemetry + previous messages.
  - Regional dialects: hindi, bhojpuri, maithili, english.
  - Amazon Bedrock converse API when MOCK_AWS=false, with smart local fallback.
"""

import json
import os
from pathlib import Path
import re
import urllib.request
import uuid

from ai_providers import generate_gemini_audio_chat, generate_gemini_json

def _load_dotenv_if_present() -> None:
    env_path = Path(__file__).resolve().parent / ".env"
    if not env_path.exists():
        return
    for line in env_path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))

_load_dotenv_if_present()

MOCK_AWS = os.getenv("MOCK_AWS", "true").lower() == "true"
AWS_REGION = os.getenv("AWS_REGION", "ap-south-1")
BEDROCK_MODEL_ID = os.getenv("BEDROCK_MODEL_ID", "apac.amazon.nova-lite-v1:0")

CROP_HI = {
    "Potato": "आलू",
    "Mustard": "सरसों",
    "Tomato": "टमाटर",
    "Peas": "मटर",
}


def infer_conversation_topic(user_text: str = "", messages: list | None = None) -> str:
    """Infers active crop topic from direct keywords or prior thread context."""
    q = (user_text or "").lower()
    messages = messages or []

    if re.search(r"fungicide|mancozeb|dawa|davai|medicine|फफूंद|दवा|दवाई", q):
        return "spray_fungicide"
    if re.search(r"urea|fertilizer|nitrogen|potash|khad|yuriya|chhidk|chhit|यूरिया|खाद|पोटाश|छीट|छिड़क", q):
        return "urea"
    if re.search(r"irrigat|water|moisture|drain|sinch|pani|paani|patwan|सिंच|पानी|पटवन|नमी|मेड़", q):
        return "irrigation"
    if re.search(r"fog|humidity|blight|fung|spot|yellow|kohra|kuhes|jhulsa|कोहरा|कुहेस|झुलसा|धब्ब|पीला|सड़", q):
        return "fog_blight"
    if re.search(r"frost|cold|freeze|temp|nursery|mulch|pala|paala|thand|पाला|ठंड|पौध|लउक|पुआल", q):
        return "frost"
    if re.search(r"morning|tomorrow|dawn|check|report|subah|bihan|bihane|bhor|kal|kaalh|सुबह|कल|काल्ह|बिहाने|भोर|जांच", q):
        return "morning_check"

    last_bot = next(
        (m for m in reversed(messages) if m.get("role") == "bot" and m.get("topic")),
        None,
    )
    last_topic = (last_bot or {}).get("topic") or "general"

    if re.search(
        r"how much|quantity|dose|kitna|ketna|katek|kab|kahiya|when|time|how|kaise|kona|why|kyon|kyo|kaahe|kahe|after|then|कितन|केतन|कतेक|कब|कहिया|कैसे|कोना|क्यों|काहे|बाद",
        q,
    ):
        return last_topic

    return last_topic if last_topic != "greeting" else "general"


def _pick_lang(lang: str, en: str, hi: str, bho: str, mai: str) -> str:
    if lang == "english":
        return en
    if lang == "bhojpuri":
        return bho
    if lang == "maithili":
        return mai
    return hi


def _build_local_reply(plot: dict, evaluation: dict, messages: list, language: str) -> dict:
    lang = (language or plot.get("dialect") or "hindi").strip().lower()
    last_user = next((m for m in reversed(messages) if m.get("role") == "user"), {})
    query = last_user.get("text", "")
    q_lower = query.lower()
    topic = infer_conversation_topic(query, messages)

    crop = plot.get("crop_type", "Potato")
    crop_hi = CROP_HI.get(crop, crop)
    stage = plot.get("growth_stage", "Vegetative")
    village = plot.get("village", "आपके गाँव")
    risk = evaluation.get("risk_level", "SAFE")
    t_min = evaluation.get("adjusted_t_min", 3.5)
    rh = evaluation.get("relative_humidity_pct", 85)
    wind = evaluation.get("wind_speed_kmh", 3.0)
    precip = float(evaluation.get("precipitation_mm") or 0.0)
    fog_hrs = evaluation.get("continuous_fog_hours", 4)
    impact = evaluation.get("time_to_impact_hour") or "~3:00 AM"
    window_str = (evaluation.get("safe_window") or {}).get("action_window") or "4:30 PM – 6:45 PM"

    is_why = bool(re.search(r"why|kyon|kyo|kaahe|kahe|reason|क्यों|काहे|कारण", q_lower))
    is_how_much = bool(re.search(r"how much|quantity|dose|kitna|ketna|katek|कितन|केतन|कतेक|मात्रा", q_lower))

    if topic == "urea":
        if is_why:
            reply = _pick_lang(
                lang,
                f"Urea pushes soft watery leaves on {crop} ({stage}), which freeze faster around {impact} ({t_min}°C) and invite Late Blight at {rh}% RH. Wait for clear sun.",
                f"यूरिया से {crop_hi} ({stage}) की पत्तियां नरम हो जाती हैं, जिससे {t_min}°C पर पाला जल्दी मारता है और {rh}% नमी में झुलसा फैलता है। धूप निकलने तक रुकें।",
                f"यूरिया डलला से {crop_hi} ({stage}) के पत्ता नरम हो जाला, जवना पर {t_min}°C ठंड में पाला आ {rh}% नमी में झुलसा जल्दी लागेला। मौसम साफ होखला पर ही खाद दीं।",
                f"यूरिया सं {crop_hi} ({stage}) के पात नरम भऽ जाइत अछि, जे {t_min}°C पर पाला आ {rh}% नमी मे झुलसा जल्दी पकड़ैत अछि। रौद निकलला पर प्रयोग करू।",
            )
        elif risk in ("CRITICAL_FROST", "BLIGHT_WATCH"):
            reply = _pick_lang(
                lang,
                f"Skip urea today on {crop} ({stage}) — {'frost risk' if risk == 'CRITICAL_FROST' else 'high humidity'} makes nitrogen harmful right now.",
                f"आज {crop_hi} ({stage}) में यूरिया बिल्कुल न डालें — {'पाले' if risk == 'CRITICAL_FROST' else 'अधिक नमी'} के समय यूरिया से फसल कमजोर होगी।",
                f"आज {crop_hi} ({stage}) में यूरिया मत छींटीं — {'पाला' if risk == 'CRITICAL_FROST' else 'बेसी नमी'} के समय यूरिया नुकसान करी।",
                f"आइ {crop_hi} ({stage}) मे यूरिया नहि छीटब — {'पाला' if risk == 'CRITICAL_FROST' else 'बेसी नमी'} मे यूरिया सं पात कमजोर पड़त।",
            )
        else:
            reply = _pick_lang(
                lang,
                f"Tonight is SAFE ({t_min}°C), but skip evening spray now (wind {wind} km/h). Apply fertilizer tomorrow morning 7–10 AM.",
                f"आज रात मौसम सुरक्षित है ({t_min}°C), पर शाम को छिड़काव न करें। कल सुबह 7 से 10 बजे शांत हवा में खाद दें।",
                f"आज रात मौसम सुरक्षित बा ({t_min}°C), बाकि साँझ के मत छींटीं। काल्ह बिहाने 7 से 10 बजे खाद दीं।",
                f"आइ राति मौसम सुरक्षित अछि ({t_min}°C), मुदा सांझ मे नहि छीटब। काल्हि भोर 7 सं 10 बजे खाद दऽ सकैत छी।",
            )
        follow_ups = [
            {
                "id": "fu-urea-why",
                "label": _pick_lang(lang, "Why skip urea?", "यूरिया क्यों नहीं?", "यूरिया काहे ना?", "यूरिया किएक नहि?"),
                "query": _pick_lang(lang, "Why should I skip urea today?", "आज यूरिया क्यों नहीं डालें?", "आज यूरिया काहे मत छींटीं?", "आइ यूरिया किएक नहि छीटब?"),
            },
            {
                "id": "fu-irr",
                "label": _pick_lang(lang, "Irrigate tonight?", "आज सिंचाई करें?", "आज पानी दीं?", "आइ पटवन करू?"),
                "query": _pick_lang(lang, "Should I irrigate tonight?", "क्या आज सिंचाई करें?", "का आज सिंचाई करीं?", "की आइ पटवन करू?"),
            },
        ]
    elif topic == "spray_fungicide":
        if is_how_much:
            reply = _pick_lang(
                lang,
                f"Mix 2g Mancozeb 75% WP per liter water (150–200L/acre) and spray both leaf surfaces of {crop} after fog lifts.",
                f"1 लीटर साफ पानी में 2 ग्राम मैनकोज़ेब 75% WP मिलाएं (150–200 लीटर/एकड़) और कोहरा हटने के बाद छिड़काव करें।",
                f"1 लीटर साफ पानी में 2 ग्राम मैनकोज़ेब 75% WP मिलाईं आ कोहरा हटला के बादे पत्ता पर छिड़कीं।",
                f"1 लीटर साफ पानि मे 2 ग्राम मैनकोज़ेब 75% WP मिलाउ आ कुहेस हटलाक बाद पात पर छीटब।",
            )
        else:
            reply = _pick_lang(
                lang,
                f"If dark blight patches appear on {crop}, spray Mancozeb 75% WP (2g/L) tomorrow 9–11 AM once leaves dry.",
                f"यदि {crop_hi} की पत्तियों पर काले धब्बे दिखें, तो कल सुबह 9–11 बजे कोहरा हटने पर मैनकोज़ेब (2 ग्राम/लीटर) का छिड़काव करें।",
                f"अगर {crop_hi} के पत्ता पर काला दाग लउके, त काल्ह बिहाने 9 से 11 बजे कोहरा साफ भइला पर मैनकोज़ेब छींटीं।",
                f"यदि {crop_hi} पात पर करिया दाग देखाय, तँ काल्हि भोर 9 सं 11 बजे कुहेस साफ भेला पर मैनकोज़ेब छीटब।",
            )
        follow_ups = [
            {
                "id": "fu-dose",
                "label": _pick_lang(lang, "How much dose?", "कितनी मात्रा?", "कितना दवाई?", "कतेक मात्रा?"),
                "query": _pick_lang(lang, "How much spray dose per liter?", "कितना पानी और दवा मिलाएं?", "कितना दवाई मिलाईं?", "कतेक पानि आ दवा मिलाउ?"),
            },
            {
                "id": "fu-morning",
                "label": _pick_lang(lang, "Morning check?", "सुबह जांच?", "बिहाने जांच?", "भोरुक जांच?"),
                "query": _pick_lang(lang, "How to inspect leaves tomorrow morning?", "कल सुबह पत्ती कैसे जांचें?", "काल्ह बिहाने पत्ता कइसे जांचीं?", "काल्हि भोर पात कोना जांचब?"),
            },
        ]
    elif topic == "irrigation":
        if precip > 2.0:
            reply = _pick_lang(
                lang,
                f"Do NOT irrigate tonight — {precip} mm rain already wet the soil. Keep drainage clear around {crop}.",
                f"आज सिंचाई बिल्कुल न करें — {precip} मिमी बारिश से नमी पर्याप्त है। {crop_hi} में जल निकासी साफ रखें।",
                f"आज पानी मत दीं — {precip} मिमी बरखा से खेत गीला बा। नाली साफ राखीं।",
                f"आइ पटवन नहि करू — {precip} मिमी वर्षा सं नमी अछि। जल निकासी साफ राखू।",
            )
        elif is_how_much:
            reply = _pick_lang(
                lang,
                "Give only 1 to 1.5 inches light furrow moisture — moisten top ridge soil before 7:00 PM, never flood.",
                "सिर्फ 1 से 1.5 इंच बहुत हल्की सिंचाई करें — शाम 7 बजे से पहले सिर्फ ऊपरी मिट्टी गीली करें, पानी न भरें।",
                "खाली 1 से 1.5 इंच हल्का पानी दीं — साँझ 7 बजे से पहिले खाली मेड़ भींगे, खेत मत भरीं।",
                "मात्र 1 सं 1.5 इंच हल्का पटवन करू — सांझ 7 बजे सं पहिने मात्र ऊपरी माटि भीजय।",
            )
        elif risk == "CRITICAL_FROST":
            reply = _pick_lang(
                lang,
                f"Yes! Apply light irrigation during {window_str} ({t_min}°C expected around {impact}). Moist soil shields {crop} ({stage}) from frost.",
                f"हाँ, {window_str} के बीच हल्की सिंचाई ज़रूर करें (रात {impact} पर {t_min}°C पाले का खतरा है)।",
                f"हाँ, {window_str} के बीच हल्का सिंचाई जरूर करीं (रात {impact} पर {t_min}°C पाला के डर बा)।",
                f"हँ, {window_str} के बीच हल्का पटवन अवश्य करू (राति {impact} पर {t_min}°C पालाक खतरा अछि)।",
            )
        else:
            reply = _pick_lang(
                lang,
                f"{'Hold irrigation tonight — humidity is ' + str(rh) + '%.' if risk == 'BLIGHT_WATCH' else f'No emergency frost irrigation needed tonight for {crop} ({t_min}°C).'}",
                f"{'आज रात सिंचाई रोकें — नमी ' + str(rh) + '% है।' if risk == 'BLIGHT_WATCH' else f'आज रात {crop_hi} के लिए विशेष सिंचाई की जरूरत नहीं है ({t_min}°C)।'}",
                f"{'आज पानी रोक दीं — नमी ' + str(rh) + '% बा।' if risk == 'BLIGHT_WATCH' else f'आज रात {crop_hi} खातिर पाला सिंचाई के जरूरत नइखे ({t_min}°C)।'}",
                f"{'आइ पटवन रोकू — नमी ' + str(rh) + '% अछि।' if risk == 'BLIGHT_WATCH' else f'आइ राति {crop_hi} लेल पालाक कोनो विशेष पटवन नहि चाही ({t_min}°C)।'}",
            )
        follow_ups = [
            {
                "id": "fu-howmuch",
                "label": _pick_lang(lang, "How much water?", "कितना पानी दें?", "कितना पानी दीं?", "कतेक पानि दी?"),
                "query": _pick_lang(lang, "How much water should I apply?", "कितना पानी देना है?", "कितना पानी देवे के बा?", "कतेक पानि देबाक अछि?"),
            },
            {
                "id": "fu-morning",
                "label": _pick_lang(lang, "Tomorrow morning?", "कल सुबह क्या करें?", "काल्ह बिहाने का करीं?", "काल्हि भोर की करू?"),
                "query": _pick_lang(lang, "What should I do tomorrow morning?", "कल सुबह क्या करें?", "काल्ह बिहाने का करे के बा?", "काल्हि भोर की करबाक अछि?"),
            },
        ]
    elif topic == "fog_blight":
        reply = _pick_lang(
            lang,
            f"{fog_hrs}h dense fog and {rh}% RH increases Late Blight risk on {crop} ({stage}). Skip urea today and inspect leaves at sunrise.",
            f"{fog_hrs} घंटे घने कोहरे और {rh}% नमी से {crop_hi} ({stage}) में झुलसा का खतरा है। आज यूरिया टालें और सुबह पत्तियां जांचें।",
            f"{fog_hrs} घंटा कोहरा आ {rh}% नमी से {crop_hi} में झुलसा के खतरा बा। आज यूरिया टाल के बिहाने पत्ता देखीं।",
            f"{fog_hrs} घंटा कुहेस आ {rh}% नमी सं {crop_hi} मे झुलसाक खतरा अछि। आइ यूरिया छोड़ू आ भोर मे पात देखू।",
        )
        follow_ups = [
            {
                "id": "fu-spray",
                "label": _pick_lang(lang, "Spray fungicide?", "दवा कब छिड़कें?", "दवाई कब छींटीं?", "दवा कहिया छीटब?"),
                "query": _pick_lang(lang, "When should I spray fungicide for blight?", "झुलसा के लिए दवा का छिड़काव कब करें?", "झुलसा के दवाई कब छींटीं?", "झुलसाक दवा कहिया छीटब?"),
            },
            {
                "id": "fu-morning",
                "label": _pick_lang(lang, "Spot blight?", "झुलसा कैसे पहचानें?", "झुलसा कइसे चीन्हीं?", "झुलसा कोना चीन्ही?"),
                "query": _pick_lang(lang, "How do I spot blight at dawn?", "सुबह झुलसा कैसे पहचानें?", "बिहाने झुलसा कइसे चीन्हीं?", "भोर मे झुलसा कोना चीन्ही?"),
            },
        ]
    elif topic == "frost":
        reply = _pick_lang(
            lang,
            f"Clear sky & calm wind ({wind} km/h) may pull {crop} canopy down to {t_min}°C around {impact}. Use light irrigation ({window_str}) and cover seedlings with dry straw.",
            f"साफ आसमान और कम हवा ({wind} km/h) से {impact} पर तापमान {t_min}°C तक गिर सकता है। शाम ({window_str}) हल्की सिंचाई करें और पौध को पुआल से ढकें।",
            f"आसमान साफ आ हवा कम ({wind} km/h) रहे से {impact} पर पारा {t_min}°C ले गिर सकेला। साँझ ({window_str}) हल्का पानी दीं आ पौध पुआल से ढकीं।",
            f"आकाश साफ आ हवा कम ({wind} km/h) रहला सं {impact} पर पारा {t_min}°C धरि खसि सकैत अछि। सांझ ({window_str}) हल्का पटवन करू आ पौध पर पुआल राखू।",
        )
        follow_ups = [
            {
                "id": "fu-howmuch-frost",
                "label": _pick_lang(lang, "How much water?", "कितना पानी दें?", "कितना पानी दीं?", "कतेक पानि दी?"),
                "query": _pick_lang(lang, "How much water for frost protection?", "पाले से बचाव के लिए कितना पानी दें?", "पाला से बचावे खातिर कितना पानी दीं?", "पाला सं बचेबाक लेल कतेक पानि दी?"),
            },
            {
                "id": "fu-morning-frost",
                "label": _pick_lang(lang, "Dawn frost check?", "सुबह पाला जांच?", "बिहाने पाला जांच?", "भोर मे पाला जांच?"),
                "query": _pick_lang(lang, "What to check tomorrow morning?", "कल सुबह पाला कैसे जांचें?", "काल्ह बिहाने पाला कइसे जांचीं?", "काल्हि भोर पाला कोना जांचब?"),
            },
        ]
    elif topic == "morning_check":
        reply = _pick_lang(
            lang,
            f"Between 7–9 AM tomorrow, check {crop} leaf tips for frost curl or dark blight spots, then submit Morning Check in the app.",
            f"कल सुबह 7–9 बजे {crop_hi} की पत्तियों के सिरों पर पाले की सिकुड़न या काले धब्बे देखें, फिर Morning Check दर्ज करें।",
            f"काल्ह बिहाने 7 से 9 बजे {crop_hi} के पत्ता पर पाला भा काला दाग देखीं आ ऐप में सुबह के जांच भरीं।",
            f"काल्हि भोर 7 सं 9 बजे {crop_hi} पात पर पाला वा करिया दाग देखू आ ऐप मे भोरुक जांच भरू।",
        )
        follow_ups = [
            {
                "id": "fu-leaf-scan",
                "label": _pick_lang(lang, "If spots seen?", "धब्बे दिखें तो?", "दाग लउके त?", "दाग देखाय तँ?"),
                "query": _pick_lang(lang, "What if I see dark spots on leaves?", "अगर पत्तियों पर काले धब्बे दिखें तो क्या करें?", "अगर पत्ता पर काला दाग लउके त का करीं?", "जँ पात पर करिया दाग देखाय तँ की करू?"),
            },
            {
                "id": "fu-urea-am",
                "label": _pick_lang(lang, "Urea tomorrow?", "कल यूरिया डालें?", "काल्ह यूरिया छींटीं?", "काल्हि यूरिया छीटब?"),
                "query": _pick_lang(lang, "Can I spray urea tomorrow morning?", "क्या कल सुबह यूरिया डाल सकते हैं?", "का काल्ह बिहाने यूरिया छींट सकीला?", "की काल्हि भोर यूरिया छीटि सकैत छी?"),
            },
        ]
    else:
        reply = _pick_lang(
            lang,
            f"For {crop} ({stage}) in {village}, tonight is {risk.replace('_', ' ')} ({t_min}°C min, {rh}% RH). Window: {window_str}.",
            f"{village} में {crop_hi} ({stage}) के लिए आज रात न्यूनतम {t_min}°C व नमी {rh}% है। सही समय: {window_str}।",
            f"{village} में {crop_hi} ({stage}) खातिर आज रात {t_min}°C ठंड आ {rh}% नमी बा। सही समय: {window_str}।",
            f"{village} मे {crop_hi} ({stage}) लेल आइ राति {t_min}°C आ नमी {rh}% अछि। सही समय: {window_str}।",
        )
        follow_ups = [
            {
                "id": "fu-gen-irr",
                "label": _pick_lang(lang, "Irrigation?", "सिंचाई सलाह", "पानी सलाह", "पटवन सलाह"),
                "query": _pick_lang(lang, "Should I irrigate tonight?", "क्या आज रात सिंचाई करें?", "का आज रात पानी दीं?", "की आइ राति पटवन करू?"),
            },
            {
                "id": "fu-gen-urea",
                "label": _pick_lang(lang, "Urea / Spray?", "यूरिया / छिड़काव", "यूरिया / दवाई", "यूरिया / दवा"),
                "query": _pick_lang(lang, "Should I spray urea today?", "क्या आज यूरिया छिड़कें?", "का आज यूरिया छींटीं?", "की आइ यूरिया छीटब?"),
            },
        ]

    return {"reply": reply, "followUps": follow_ups, "topic": topic, "source": "local"}


def _synthesize_chat_reply_audio(reply_text: str, dialect: str = "hindi") -> dict | None:
    if not reply_text:
        return None
    try:
        from datetime import datetime, timedelta, timezone
        import hashlib
        from send_voice_alert import _synthesize_and_upload_audio

        ist_date = datetime.now(timezone(timedelta(hours=5, minutes=30))).strftime("%Y-%m-%d")
        digest = hashlib.sha256(f"{dialect}:{reply_text}".encode("utf-8")).hexdigest()[:16]
        s3_key = f"advisories/chat/{ist_date}/{digest}.mp3"
        return _synthesize_and_upload_audio(s3_key, f"<speak>{reply_text}</speak>", dialect=dialect)
    except Exception:
        return None


def answer_fasal_salah_chat(plot: dict, evaluation: dict, messages: list, language: str = "hindi") -> dict:
    """Answers farmer follow-up question grounded in plot telemetry and chat thread."""
    lang = (language or plot.get("dialect") or "hindi").lower()
    if not MOCK_AWS:
        history_lines = "\n".join(
            f"{m.get('role', 'user').upper()}: {m.get('text', '')}"
            for m in messages[-8:]
        )
        system_prompt = (
            "You are FasalKavach (Fasal Salah), a hyperlocal crop advisor for Indian smallholder farmers. "
            f"Respond concisely in 2 natural sentences STRICTLY in {lang} "
            "(authentic Bihar Bhojpuri Devanagari for bhojpuri — do not reply in plain Hindi; "
            "authentic Mithila Maithili Devanagari for maithili — do not reply in plain Hindi; "
            "clear Hindi Devanagari for hindi; natural Indian English for english). "
            f"Plot telemetry: crop={plot.get('crop_type')}, stage={plot.get('growth_stage')}, "
            f"village={plot.get('village')}, risk={evaluation.get('risk_level')}, "
            f"min_temp={evaluation.get('adjusted_t_min')}C, humidity={evaluation.get('relative_humidity_pct')}%, "
            f"wind={evaluation.get('wind_speed_kmh')}km/h, precip={evaluation.get('precipitation_mm')}mm, "
            f"safe_window={(evaluation.get('safe_window') or {}).get('action_window')}. "
            "Return strict JSON: {\"reply\": \"...\", \"topic\": \"urea|irrigation|fog_blight|frost|morning_check|spray_fungicide|general\"}."
        )

        gemini_res = generate_gemini_json(system_prompt, history_lines, temperature=0.25)
        if gemini_res and gemini_res.get("reply"):
            local_fallback = _build_local_reply(plot, evaluation, messages, lang)
            reply_text = gemini_res["reply"].strip()
            return {
                "reply": reply_text,
                "followUps": local_fallback["followUps"],
                "topic": gemini_res.get("topic") or local_fallback["topic"],
                "source": "gemini",
                "audio": _synthesize_chat_reply_audio(reply_text, dialect=lang),
            }

        try:
            import boto3  # noqa: PLC0415

            client = boto3.client("bedrock-runtime", region_name=AWS_REGION)
            resp = client.converse(
                modelId=BEDROCK_MODEL_ID,
                system=[{"text": system_prompt}],
                messages=[{"role": "user", "content": [{"text": history_lines}]}],
                inferenceConfig={"maxTokens": 260, "temperature": 0.25},
            )
            raw_text = resp["output"]["message"]["content"][0]["text"]
            m = re.search(r"\{.*\}", raw_text, re.DOTALL)
            if m:
                parsed = json.loads(m.group(0))
                local_fallback = _build_local_reply(plot, evaluation, messages, lang)
                reply_text = (parsed.get("reply") or local_fallback["reply"]).strip()
                return {
                    "reply": reply_text,
                    "followUps": local_fallback["followUps"],
                    "topic": parsed.get("topic") or local_fallback["topic"],
                    "source": "bedrock",
                    "audio": _synthesize_chat_reply_audio(reply_text, dialect=lang),
                }
        except Exception:
            pass

    fallback = _build_local_reply(plot, evaluation, messages, lang)
    if not MOCK_AWS:
        fallback["audio"] = _synthesize_chat_reply_audio(fallback["reply"], dialect=lang)
    return fallback


def _post_multipart_audio(url: str, headers: dict, fields: dict, audio_bytes: bytes, filename: str, content_type: str) -> dict | None:
    boundary = f"----FasalKavach{uuid.uuid4().hex}"
    body = bytearray()

    for key, val in fields.items():
        body.extend(f"--{boundary}\r\n".encode("utf-8"))
        body.extend(f'Content-Disposition: form-data; name="{key}"\r\n\r\n'.encode("utf-8"))
        body.extend(f"{val}\r\n".encode("utf-8"))

    body.extend(f"--{boundary}\r\n".encode("utf-8"))
    body.extend(
        f'Content-Disposition: form-data; name="file"; filename="{filename}"\r\n'
        f"Content-Type: {content_type}\r\n\r\n".encode("utf-8")
    )
    body.extend(audio_bytes)
    body.extend(f"\r\n--{boundary}--\r\n".encode("utf-8"))

    req = urllib.request.Request(
        url,
        data=bytes(body),
        headers={
            **headers,
            "Content-Type": f"multipart/form-data; boundary={boundary}",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=15) as resp:
        return json.loads(resp.read().decode("utf-8"))


def transcribe_and_answer_audio(
    audio_bytes: bytes,
    filename: str = "voice-query.webm",
    content_type: str = "audio/webm",
    plot: dict | None = None,
    evaluation: dict | None = None,
    messages: list | None = None,
    language: str = "hindi",
) -> dict:
    """
    Transcribes recorded farmer voice audio AND answers crop questions:
      1. Google Gemini Multimodal Audio (uses GEMINI_API_KEY — works in Brave/all browsers)
      2. Sarvam AI (saarika:v2) / OpenAI Whisper fallback if configured
    """
    _load_dotenv_if_present()
    lang = (language or (plot or {}).get("dialect") or "hindi").lower()
    active_plot = plot or {}
    active_eval = evaluation or {}

    if not MOCK_AWS and audio_bytes:
        system_prompt = (
            "You are FasalKavach (Fasal Salah), a hyperlocal crop advisor for Indian smallholder farmers. "
            f"Transcribe the farmer's voice audio accurately and reply concisely in 2 helpful sentences STRICTLY in {lang} "
            "(authentic Bihar Bhojpuri Devanagari for bhojpuri — do not reply in plain Hindi; "
            "authentic Mithila Maithili Devanagari for maithili — do not reply in plain Hindi; "
            "clear Hindi Devanagari for hindi; natural Indian English for english). "
            f"Plot telemetry: crop={active_plot.get('crop_type', 'Potato')}, "
            f"stage={active_plot.get('growth_stage', 'Vegetative')}, "
            f"village={active_plot.get('village', 'your village')}, "
            f"risk={active_eval.get('risk_level', 'SAFE')}, "
            f"min_temp={active_eval.get('adjusted_t_min', 'N/A')}C, "
            f"humidity={active_eval.get('relative_humidity_pct', 'N/A')}%, "
            f"safe_window={(active_eval.get('safe_window') or {}).get('action_window', 'Morning/Evening')}. "
            'Return strict JSON: {"transcript": "...", "reply": "...", '
            '"topic": "urea|irrigation|fog_blight|frost|morning_check|spray_fungicide|general"}.'
        )
        history_ctx = "\n".join(
            f"{m.get('role', 'user').upper()}: {m.get('text', '')}"
            for m in (messages or [])[-6:]
        )
        gemini_audio = generate_gemini_audio_chat(
            audio_bytes=audio_bytes,
            audio_mime=content_type or "audio/webm",
            system_prompt=system_prompt,
            user_context=f"Recent conversation:\n{history_ctx}" if history_ctx else "",
        )
        if gemini_audio and gemini_audio.get("transcript") and gemini_audio.get("reply"):
            local_meta = _build_local_reply(
                active_plot,
                active_eval,
                [*(messages or []), {"role": "user", "text": gemini_audio["transcript"]}],
                lang,
            )
            reply_text = gemini_audio["reply"].strip()
            return {
                "transcript": gemini_audio["transcript"].strip(),
                "reply": reply_text,
                "followUps": local_meta["followUps"],
                "topic": gemini_audio.get("topic") or local_meta["topic"],
                "source": "gemini_audio",
                "audio": _synthesize_chat_reply_audio(reply_text, dialect=lang),
            }

    sarvam_key = os.getenv("SARVAM_API_KEY", "").strip()
    openai_key = os.getenv("OPENAI_API_KEY", "").strip()
    if sarvam_key.lower() in ("none", "null"):
        sarvam_key = ""
    if openai_key.lower() in ("none", "null"):
        openai_key = ""
    transcript = ""

    if sarvam_key and audio_bytes:
        try:
            res = _post_multipart_audio(
                "https://api.sarvam.ai/speech-to-text",
                headers={"api-subscription-key": sarvam_key},
                fields={"model": "saarika:v2", "language_code": "en-IN" if lang == "english" else "hi-IN"},
                audio_bytes=audio_bytes,
                filename=filename,
                content_type=content_type,
            )
            transcript = (res or {}).get("transcript", "").strip()
        except Exception:
            transcript = ""

    if not transcript and openai_key and audio_bytes:
        try:
            res = _post_multipart_audio(
                "https://api.openai.com/v1/audio/transcriptions",
                headers={"Authorization": f"Bearer {openai_key}"},
                fields={"model": "whisper-1", "language": "en" if lang == "english" else "hi"},
                audio_bytes=audio_bytes,
                filename=filename,
                content_type=content_type,
            )
            transcript = (res or {}).get("text", "").strip()
        except Exception:
            transcript = ""

    if not transcript:
        return {
            "unsupportedLocal": True,
            "message": "Could not transcribe voice audio automatically. Check GEMINI_API_KEY or type your question.",
        }

    next_messages = [*(messages or []), {"role": "user", "text": transcript}]
    chat_res = answer_fasal_salah_chat(
        plot=active_plot,
        evaluation=active_eval,
        messages=next_messages,
        language=lang,
    )
    return {
        "transcript": transcript,
        **chat_res,
    }
