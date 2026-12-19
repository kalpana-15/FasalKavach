"""
FasalKavach Photo-Based Leaf Blight Triage (Multimodal AI AWS Lambda Handler).
Accepts a base64 leaf image (potato or tomato) and classifies:
  - LATE_BLIGHT (झुलसा रोग)
  - FROST_BURN (पाला चोट)
  - HEALTHY (स्वस्थ फसल)
Returns a 3-line Hindi verdict + phonetic Polly Kajal speech script.
"""

import base64
from datetime import datetime, timedelta, timezone
import json
import os
import re

from ai_providers import generate_gemini_json
from send_voice_alert import _synthesize_and_upload_audio

IST = timezone(timedelta(hours=5, minutes=30))
MOCK_AWS = os.getenv("MOCK_AWS", "true").lower() == "true"
AWS_REGION = os.getenv("AWS_REGION", "ap-south-1")
BEDROCK_MODEL_ID = os.getenv("BEDROCK_MODEL_ID", "apac.amazon.nova-lite-v1:0")

MOCK_VERDICTS = {
    "LATE_BLIGHT": {
        "diagnosis": "LATE_BLIGHT",
        "diagnosis_label_hi": "झुलसा रोग (Late Blight)",
        "diagnosis_label_en": "Early Late Blight Lesions",
        "confidence_pct": 91,
        "severity": "HIGH",
        "verdict_lines_hi": [
            "पत्तियों के किनारों पर गहरे भूरे-काले पानी जैसे धब्बे झुलसा रोग (Phytophthora infestans) के शुरुआती लक्षण हैं।",
            "कल सुबह कोहरा छंटने के बाद मैनकोज़ेब (Mancozeb 75% WP, 2 ग्राम/लीटर) का छिड़काव करें।",
            "अभी खेत में यूरिया बिल्कुल न डालें और संक्रमित पत्तियों को खेत से बाहर निकाल दें।",
        ],
        "polly_script": (
            "<speak>फसलकवच पत्ता जांच परिणाम। आपकी फसल की पत्तियों पर झुलसा रोग के शुरुआती लक्षण दिख रहे हैं। "
            '<break time="400ms"/>कल सुबह कोहरा छंटने के बाद फफूंदनाशी का छिड़काव करें और यूरिया बिल्कुल न डालें।</speak>'
        ),
    },
    "FROST_BURN": {
        "diagnosis": "FROST_BURN",
        "diagnosis_label_hi": "पाला चोट (Frost Burn)",
        "diagnosis_label_en": "Radiative Frost Cell Damage",
        "confidence_pct": 89,
        "severity": "HIGH",
        "verdict_lines_hi": [
            "ऊपरी पत्तियों का झुलसा हुआ, मुड़ा और मुरझाया रंग रात के पाले (Frost Injury) से कोशिका जमने का संकेत है।",
            "आज शाम 7 बजे से पहले हल्की सिंचाई करें ताकि मिट्टी का तापमान बना रहे और आगे नुकसान न हो।",
            "प्रभावित पत्तियों को तुरंत न काटें; हल्की धूप निकलने पर घुलनशील पोटाश (NPK 0:0:50) का छिड़काव मददगार होगा।",
        ],
        "polly_script": (
            "<speak>फसलकवच पत्ता जांच परिणाम। पत्तियों पर पाले की चोट के लक्षण दिखाई दे रहे हैं। "
            '<break time="400ms"/>आगे बचाव के लिए आज शाम सात बजे से पहले खेत में हल्की सिंचाई ज़रूर कर दें।</speak>'
        ),
    },
    "HEALTHY": {
        "diagnosis": "HEALTHY",
        "diagnosis_label_hi": "स्वस्थ पत्ता (Healthy Leaf)",
        "diagnosis_label_en": "Healthy Foliage — No Active Lesion",
        "confidence_pct": 95,
        "severity": "LOW",
        "verdict_lines_hi": [
            "पत्ती का रंग गहरा हरा और सतह साफ है — अभी झुलसा रोग या पाले की कोई चोट नहीं दिख रही है।",
            "नियमित निगरानी जारी रखें और अनावश्यक फफूंदनाशी छिड़काव से बचें।",
            "शाम 4 बजे के फसलकवच मौसम अलर्ट के अनुसार ही सिंचाई या खाद का निर्णय लें।",
        ],
        "polly_script": (
            "<speak>फसलकवच पत्ता जांच परिणाम। आपकी फसल की पत्तियां बिल्कुल स्वस्थ हैं और कोई रोग नहीं है। "
            '<break time="400ms"/>शाम चार बजे के मौसम अलर्ट का पालन करते रहें।</speak>'
        ),
    },
}


def _infer_mock_category(filename: str = "", hint: str = "") -> str:
    combined = f"{filename} {hint}".lower()
    if any(k in combined for k in ("frost", "pala", "burn", "freeze", "ice")):
        return "FROST_BURN"
    if any(k in combined for k in ("healthy", "green", "fresh", "ok", "swasth")):
        return "HEALTHY"
    return "LATE_BLIGHT"


def triage_leaf_image(
    image_base64: str = "",
    media_type: str = "image/jpeg",
    filename: str = "",
    crop_type: str = "Potato",
    demo_hint: str = "",
    dialect: str = "hindi",
) -> dict:
    eval_date = datetime.now(IST).strftime("%Y-%m-%d")
    clean_dialect = (dialect or "hindi").lower()

    if MOCK_AWS:
        cat = _infer_mock_category(filename, demo_hint)
        verdict = dict(MOCK_VERDICTS[cat])
        audio_meta = _synthesize_and_upload_audio(
            f"advisories/leaf-triage-{cat.lower()}/{eval_date}.mp3",
            verdict["polly_script"],
            dialect=clean_dialect,
        )
        return {
            "crop_type": crop_type,
            "model_used": "mock-bedrock-vision",
            "is_fallback": True,
            **verdict,
            "audio": audio_meta,
        }

    img_format = "png" if "png" in media_type.lower() else "jpeg"
    raw_b64 = image_base64.split(",")[-1] if image_base64 else ""
    try:
        image_bytes = base64.b64decode(raw_b64) if raw_b64 else b""
    except Exception:
        image_bytes = b""

    system_prompt = (
        "You are an expert Indian plant pathologist diagnosing crop leaves for smallholder farmers. "
        "Carefully inspect ONLY what is visibly present in the image — never guess blindly. "
        "Return ONLY valid JSON with keys: "
        "is_crop_leaf (bool), "
        "diagnosis (LATE_BLIGHT|FROST_BURN|OTHER_DISEASE|HEALTHY|UNRECOGNIZED), "
        "diagnosis_label_hi (clear short label in Devanagari/English), "
        "diagnosis_label_en (clear English clinical title), "
        "confidence_pct (int 0-100), "
        "severity (LOW|MEDIUM|HIGH), "
        "observed_symptoms (array of 2 short visual observations you directly see in the photo), "
        f"verdict_lines_hi (array of 3 concise actionable sentences written in {clean_dialect} dialect), "
        f"polly_script (SSML <speak>...</speak> voice summary in {clean_dialect} dialect with <break time=\"400ms\"/> before action). "
        "If the image is NOT a plant/leaf or is too blurry, set is_crop_leaf=false and diagnosis=UNRECOGNIZED."
    )
    prompt = (
        f"Inspect this uploaded image for a {crop_type} farm (optional hint: {demo_hint or 'none'}). "
        "Distinguish Late Blight (dark water-soaked necrotic spots/halos), Radiative Frost Burn "
        "(curled blackened/water-frozen apical margins), Other Disease/Nutrient stress, Healthy Foliage, or Unrecognized."
    )

    parsed = None
    model_used = "offline_template_fallback"
    is_fallback = True

    if image_bytes:
        gemini_res = generate_gemini_json(
            system_prompt,
            prompt,
            image_bytes=image_bytes,
            image_mime=media_type or "image/jpeg",
            temperature=0.2,
        )
        if gemini_res and gemini_res.get("diagnosis"):
            parsed = gemini_res
            model_used = gemini_res.pop("_model_used", None) or "gemini-vision"
            is_fallback = False

    if not parsed and image_bytes:
        try:
            import boto3

            client = boto3.client("bedrock-runtime", region_name=AWS_REGION)
            resp = client.converse(
                modelId=BEDROCK_MODEL_ID,
                messages=[
                    {
                        "role": "user",
                        "content": [
                            {"image": {"format": img_format, "source": {"bytes": image_bytes}}},
                            {"text": f"{system_prompt}\n{prompt}"},
                        ],
                    }
                ],
                inferenceConfig={"maxTokens": 500, "temperature": 0.2},
            )
            raw_text = resp["output"]["message"]["content"][0]["text"].strip()
            match = re.search(r"\{.*\}", raw_text, re.DOTALL)
            if match:
                parsed = json.loads(match.group(0))
                model_used = BEDROCK_MODEL_ID
                is_fallback = False
        except Exception:
            parsed = None

    if not parsed:
        if image_bytes and not demo_hint:
            parsed = {
                "is_crop_leaf": True,
                "diagnosis": "UNRECOGNIZED",
                "diagnosis_label_hi": "फोटो विश्लेषण अभी उपलब्ध नहीं (Retry Photo Check)",
                "diagnosis_label_en": "Live Vision Service Temporarily Unavailable",
                "confidence_pct": 0,
                "severity": "LOW",
                "observed_symptoms": ["Live AI vision could not inspect this photo right now."],
                "verdict_lines_hi": [
                    "लाइव AI पत्ता जांच सेवा अभी उपलब्ध नहीं हो सकी, इसलिए गलत परिणाम नहीं दिखाया गया है।",
                    "कृपया दिन की साफ रोशनी में पत्ती की नज़दीकी फोटो दोबारा अपलोड करें।",
                    "आपात स्थिति में अपने क्षेत्र के कृषि विशेषज्ञ या सरपंच से संपर्क करें।",
                ],
                "polly_script": (
                    "<speak>लाइव पत्ता जांच सेवा अभी उपलब्ध नहीं हो सकी। कृपया साफ रोशनी में पत्ती की फोटो दोबारा भेजें।</speak>"
                ),
            }
        else:
            cat = _infer_mock_category(filename, demo_hint)
            parsed = dict(MOCK_VERDICTS[cat])

    diag = parsed.get("diagnosis", "unknown").lower()
    audio_meta = _synthesize_and_upload_audio(
        f"advisories/leaf-triage-{diag}-{clean_dialect}/{eval_date}.mp3",
        parsed.get("polly_script", MOCK_VERDICTS["LATE_BLIGHT"]["polly_script"]),
        dialect=clean_dialect,
    )

    return {
        "crop_type": crop_type,
        "model_used": model_used,
        "is_fallback": is_fallback,
        **parsed,
        "audio": audio_meta,
    }


def lambda_handler(event, context=None):
    body = event.get("body", event) if isinstance(event, dict) else {}
    if isinstance(body, str):
        body = json.loads(body)

    result = triage_leaf_image(
        image_base64=body.get("image_base64", ""),
        media_type=body.get("media_type", "image/jpeg"),
        filename=body.get("filename", ""),
        crop_type=body.get("crop_type", "Potato"),
        demo_hint=body.get("demo_hint", ""),
    )
    return {
        "statusCode": 200,
        "headers": {
            "Content-Type": "application/json",
            "Access-Control-Allow-Origin": "*",
        },
        "body": json.dumps(result, ensure_ascii=False),
    }
