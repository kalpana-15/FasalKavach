"""
FasalKavach Voice & SMS Advisory Dispatcher (AWS Lambda Handler).
Orchestrates:
  1. Amazon Bedrock (converse API) -> dual output: display_text + phonetic polly_script
  2. Amazon Polly (Kajal hi-IN Neural) -> 22.05kHz MP3 with <break time="400ms"/> SSML
  3. Amazon S3 -> stores at s3://fasalkavach-voice-advisories/advisories/{plot_id}/{date}.mp3
  4. Amazon SNS -> transactional low-bandwidth SMS (FASALKAVACH / फसलकवच) + wa.me link
"""

from datetime import datetime, timedelta, timezone
import json
import os
import re
from urllib.parse import quote

IST = timezone(timedelta(hours=5, minutes=30))

MOCK_AWS = os.getenv("MOCK_AWS", "true").lower() == "true"
AWS_REGION = os.getenv("AWS_REGION", "ap-south-1")
S3_VOICE_BUCKET = os.getenv("S3_VOICE_BUCKET", "fasalkavach-voice-advisories")
BEDROCK_MODEL_ID = os.getenv("BEDROCK_MODEL_ID", "apac.amazon.nova-lite-v1:0")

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


def _build_mock_dual_advisory(plot: dict, evaluation: dict) -> dict:
    """
    Produces realistic dialect-specific display_text AND normalized phonetic
    Devanagari polly_script with <break time="400ms"/> SSML pauses.
    """
    farmer = plot.get("farmer_name", "किसान भाई")
    first_name = farmer.split()[0]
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
        if dialect == "bhojpuri":
            display_text = (
                f"प्रणाम {first_name} जी! आज रात 3 बजे के आसपास {village} ({district}) में "
                f"रउआ {crop_hi} ({stage}) के खेत में पाला (ओस बिंदु {dew_pt}°C, हवा {wind} km/h) "
                f"पड़े के खतरा बा। फसल बचावे खातिर आज साँझ 7 बजे से पहिले हल्की सिंचाई जरूर कर दीं।"
                + (" बिहाने कोहरा रहे त यूरिया मत छींटीं।" if blight_co else "")
            )
            polly_script = (
                f"<speak>नमस्ते {first_name} जी। आज रात तीन बजे के आस पास आपके {crop_hi} के खेत में "
                f"पाला पड़ने की संभावना है, क्योंकि आसमान साफ है और हवा कम है। "
                f'<break time="400ms"/>फसल को बचाने के लिए आज शाम सात बजे से पहले हल्की सिंचाई ज़रूर कर दें। '
                f"{morning_caution_hi}</speak>"
            )
        elif dialect == "maithili":
            display_text = (
                f"प्रणाम {first_name} जी! आइ राति 3 बजे लगभग {village} ({district}) मे "
                f"अहाँक {crop_hi} ({stage}) खेत मे पाला (ओस बिंदु {dew_pt}°C, हवा {wind} km/h) "
                f"गिरबाक संभावना अछि। फसल बचएबाक लेल आइ सांझ 7 बजे सं पहिने हल्का पटवन अवश्य कऽ दिअ।"
                + (" भोर मे कुहेस रहला पर यूरिया नहि छीटब।" if blight_co else "")
            )
            polly_script = (
                f"<speak>नमस्ते {first_name} जी। आज रात तीन बजे के आस पास आपके {crop_hi} के खेत में "
                f"पाला पड़ने की संभावना है, क्योंकि तापमान {t_min} डिग्री और हवा कम है। "
                f'<break time="400ms"/>फसल को बचाने के लिए आज शाम सात बजे से पहले हल्की सिंचाई ज़रूर कर दें। '
                f"{morning_caution_hi}</speak>"
            )
        elif dialect == "english":
            display_text = (
                f"Namaste {first_name} ji. Ground frost is likely around 3 AM tonight in {village} ({district}) "
                f"for your {crop} ({stage}) plot (Adj Min {t_min}°C, Dew Pt {dew_pt}°C, Wind {wind} km/h). "
                f"Apply light evening irrigation before 7:00 PM today to protect the crop.{morning_caution_en}"
            )
            polly_script = (
                f"<speak>नमस्ते {first_name} जी। आज रात तीन बजे के आस पास आपके {crop_hi} के खेत में "
                f"पाला पड़ने की संभावना है। "
                f'<break time="400ms"/>फसल को बचाने के लिए आज शाम सात बजे से पहले हल्की सिंचाई ज़रूर कर दें। '
                f"{morning_caution_hi}</speak>"
            )
        else:  # hindi
            display_text = (
                f"नमस्ते {first_name} जी। आज रात 3 बजे के आसपास {village} ({district}) में आपके "
                f"{crop_hi} ({stage}) के खेत में पाला पड़ने की संभावना है (ओस बिंदु {dew_pt}°C, हवा {wind} km/h)। "
                f"फसल को बचाने के लिए आज शाम 7 बजे से पहले हल्की सिंचाई ज़रूर कर दें।{morning_caution_hi}"
            )
            polly_script = (
                f"<speak>नमस्ते {first_name} जी। आज रात तीन बजे के आस पास आपके {crop_hi} के खेत में "
                f"पाला पड़ने की संभावना है, क्योंकि आसमान साफ है और हवा कम है। "
                f'<break time="400ms"/>फसल को बचाने के लिए आज शाम सात बजे से पहले हल्की सिंचाई ज़रूर कर दें। '
                f"{morning_caution_hi}</speak>"
            )

    elif risk == "BLIGHT_WATCH":
        if dialect == "bhojpuri":
            display_text = (
                f"प्रणाम {first_name} जी। पिछला {fog_hrs} घंटा से {village} में घना कोहरा आ नमी 90% से ऊपर बा। "
                f"रउआ {crop_hi} के फसल में झुलसा रोग (लेेट ब्लाइट) लाग सकेला। "
                f"आज यूरिया के छिड़काव मत करीं आ बिहाने पत्ता के जांच जरूर करीं।"
            )
            polly_script = (
                f"<speak>नमस्ते {first_name} जी। पिछले {fog_hrs} घंटों से हवा में नमी नब्बे प्रतिशत से ज़्यादा है "
                f"और घना कोहरा है। आपके {crop_hi} की फसल में झुलसा रोग लग सकता है। "
                f'<break time="400ms"/>आज यूरिया का छिड़काव न करें और सुबह फसल की जांच ज़रूर करें।</speak>'
            )
        elif dialect == "maithili":
            display_text = (
                f"प्रणाम {first_name} जी। पिछला {fog_hrs} घंटा सं {village} मे घना कुहेस आ नमी 90% सं बेसी अछि। "
                f"अहाँक {crop_hi} खेत मे झुलसा रोग लागि सकैत अछि। "
                f"आइ यूरिया नहि छीटब आ भोर मे पात के जांच अवश्य करब।"
            )
            polly_script = (
                f"<speak>नमस्ते {first_name} जी। पिछले {fog_hrs} घंटों से हवा में नमी नब्बे प्रतिशत से ज़्यादा है "
                f"और घना कोहरा है। आपके {crop_hi} की फसल में झुलसा रोग लग सकता है। "
                f'<break time="400ms"/>आज यूरिया का छिड़काव न करें और सुबह फसल की जांच ज़रूर करें।</speak>'
            )
        elif dialect == "english":
            display_text = (
                f"Namaste {first_name} ji. {fog_hrs} consecutive hours of dense fog and >90% humidity detected in "
                f"{village} ({district}), raising Late Blight risk on your {crop} ({stage}). "
                f"Avoid nitrogen/urea spraying today and inspect leaves tomorrow morning."
            )
            polly_script = (
                f"<speak>नमस्ते {first_name} जी। पिछले {fog_hrs} घंटों से हवा में नमी नब्बे प्रतिशत से ज़्यादा है "
                f"और घना कोहरा है। आपके {crop_hi} की फसल में झुलसा रोग लग सकता है। "
                f'<break time="400ms"/>आज यूरिया का छिड़काव न करें और सुबह फसल की जांच ज़रूर करें।</speak>'
            )
        else:
            display_text = (
                f"नमस्ते {first_name} जी। पिछले {fog_hrs} घंटों से {village} में हवा में नमी 90% से ज़्यादा है "
                f"और घना कोहरा है। आपकी {crop_hi} ({stage}) की फसल में झुलसा रोग (Late Blight) लग सकता है। "
                f"आज यूरिया का छिड़काव न करें और सुबह पत्तियों की जांच करें।"
            )
            polly_script = (
                f"<speak>नमस्ते {first_name} जी। पिछले {fog_hrs} घंटों से हवा में नमी नब्बे प्रतिशत से ज़्यादा है "
                f"और घना कोहरा है। आपके {crop_hi} की फसल में झुलसा रोग लग सकता है। "
                f'<break time="400ms"/>आज यूरिया का छिड़काव न करें और सुबह फसल की जांच ज़रूर करें।</speak>'
            )
    else:  # SAFE
        if dialect == "english":
            display_text = (
                f"Namaste {first_name} ji. Tonight's forecast for your {crop} plot in {village} ({district}) "
                f"is SAFE (Min {t_min}°C, Dew Pt {dew_pt}°C). No frost or blight intervention needed."
            )
        elif dialect == "bhojpuri":
            display_text = (
                f"प्रणाम {first_name} जी। आज रात {village} में रउआ {crop_hi} के खेत में पाला या झुलसा के कवनो खतरा नइखे। "
                f"मौसम सामान्य रही।"
            )
        elif dialect == "maithili":
            display_text = (
                f"प्रणाम {first_name} जी। आइ राति {village} मे अहाँक {crop_hi} खेत मे पाला वा झुलसाक कोनो खतरा नहि अछि। "
                f"मौसम सामान्य रहत।"
            )
        else:
            display_text = (
                f"नमस्ते {first_name} जी। आज रात {village} में आपके {crop_hi} के खेत में पाला या झुलसा रोग "
                f"का कोई खतरा नहीं है। मौसम सामान्य रहेगा।"
            )
        polly_script = (
            f"<speak>नमस्ते {first_name} जी। आज रात आपके {crop_hi} के खेत में पाला या झुलसा रोग का कोई खतरा नहीं है। "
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
    Calls Amazon Bedrock Converse API in ap-south-1 and requests strict JSON
    containing both display_text (natural regional dialect) and polly_script
    (normalized phonetic Devanagari with <break time="400ms"/> SSML).
    """
    if MOCK_AWS:
        return _build_mock_dual_advisory(plot, evaluation)

    import boto3

    client = boto3.client("bedrock-runtime", region_name=AWS_REGION)
    dialect = (plot.get("dialect") or "hindi").lower()
    crop = plot.get("crop_type", "Potato")
    stage = plot.get("growth_stage", "Tuber/Pod")
    risk = evaluation.get("risk_level", "SAFE")
    blight_co = evaluation.get("blight_co_risk", False)

    system_prompt = (
        "You are FasalKavach, a helpful North Indian agricultural microclimate advisor. "
        "Return ONLY valid JSON with two keys: 'display_text' and 'polly_script'. "
        "1) 'display_text': 3 short, empathetic sentences in the requested dialect "
        "(hindi, bhojpuri, maithili, or english) tailored to crop and stage. "
        "2) 'polly_script': Valid SSML wrapped in <speak>...</speak> written in normalized "
        "phonetic Devanagari optimized for Amazon Polly Neural voice Kajal (hi-IN), "
        "inserting <break time=\"400ms\"/> right before the concrete farmer action step."
    )

    user_prompt = (
        f"Farmer: {plot.get('farmer_name')}, Village: {plot.get('village')} ({plot.get('district')}), "
        f"Crop: {crop} ({stage}), Dialect: {dialect}, Risk: {risk}, "
        f"BlightCoRisk: {blight_co}, AdjustedMinTempC: {evaluation.get('adjusted_t_min')}, "
        f"DewPointC: {evaluation.get('dew_point')}, WindKmh: {evaluation.get('wind_speed_kmh')}, "
        f"ConsecutiveFogHours: {evaluation.get('consecutive_fog_hours')}."
    )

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
        }
    return _build_mock_dual_advisory(plot, evaluation)


def _synthesize_and_upload_audio(plot_id: str, polly_script: str, eval_date: str) -> dict:
    """
    Synthesizes MP3 using Amazon Polly Kajal (hi-IN Neural, 22.05kHz) and stores
    in s3://fasalkavach-voice-advisories/advisories/{plot_id}/{YYYY-MM-DD}.mp3
    """
    s3_key = f"advisories/{plot_id}/{eval_date}.mp3"
    s3_url = f"https://{S3_VOICE_BUCKET}.s3.{AWS_REGION}.amazonaws.com/{s3_key}"

    if MOCK_AWS:
        return {
            "s3_bucket": S3_VOICE_BUCKET,
            "s3_key": s3_key,
            "audio_url": s3_url,
            "voice_id": "Kajal",
            "language_code": "hi-IN",
            "engine": "neural",
            "sample_rate": "22050",
            "mock_audio": True,
        }

    import boto3

    polly = boto3.client("polly", region_name=AWS_REGION)
    s3 = boto3.client("s3", region_name=AWS_REGION)

    polly_resp = polly.synthesize_speech(
        Engine="neural",
        LanguageCode="hi-IN",
        VoiceId="Kajal",
        OutputFormat="mp3",
        SampleRate="22050",
        TextType="ssml",
        Text=polly_script,
    )
    audio_bytes = polly_resp["AudioStream"].read()

    s3.put_object(
        Bucket=S3_VOICE_BUCKET,
        Key=s3_key,
        Body=audio_bytes,
        ContentType="audio/mpeg",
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
        "voice_id": "Kajal",
        "language_code": "hi-IN",
        "engine": "neural",
        "sample_rate": "22050",
        "mock_audio": False,
    }


def build_sms_payload(plot: dict, evaluation: dict, audio_url: str) -> dict:
    """
    Formats low-bandwidth transactional SMS in English/Hinglish (FASALKAVACH)
    and Devanagari (फसलकवच), plus a 1-tap WhatsApp wa.me volunteer broadcast link.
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
    short_audio = audio_url

    if risk == "CRITICAL_FROST":
        action_en = "Light irrigation before 7PM."
        if blight_co:
            action_en += " Avoid morning urea."
        sms_en = (
            f"FASALKAVACH [CRITICAL FROST]: {crop} ({district}) risk ~3AM "
            f"(Dew Pt {dew_pt}C, Wind {wind}km/h).\n"
            f"ACTION: {action_en}\n"
            f"Audio: {short_audio}\n"
            f"Reply 1=Done"
        )
        caution_hi = " कल सुबह यूरिया न डालें।" if blight_co else ""
        sms_hi = (
            f"फसलकवच [गंभीर पाला चेतावनी]: {district} ({village}) - {crop_hi} को आज रात ~3 बजे "
            f"पाले का खतरा है (ओस बिंदु {dew_pt}°C, हवा {wind} km/h)।\n"
            f"उपाय: शाम 7 बजे से पहले हल्की सिंचाई करें।{caution_hi}\n"
            f"सुनें: {short_audio}\n"
            f"सिंचाई हो जाने पर 1 लिखकर भेजें।"
        )
    elif risk == "BLIGHT_WATCH":
        sms_en = (
            f"FASALKAVACH [BLIGHT WATCH]: {crop} ({district}) {fog_hrs}h dense fog >90% RH.\n"
            f"ACTION: Avoid urea spray today; check leaves AM.\n"
            f"Audio: {short_audio}\n"
            f"Reply 1=Checked"
        )
        sms_hi = (
            f"फसलकवच [झुलसा रोग सतर्कता]: {district} ({village}) - {crop_hi} पर {fog_hrs} घंटे घना कोहरा (>90% नमी)।\n"
            f"उपाय: आज यूरिया का छिड़काव न करें, सुबह पत्तियां जांचें।\n"
            f"सुनें: {short_audio}\n"
            f"जांच के बाद 1 लिखकर भेजें।"
        )
    else:
        sms_en = (
            f"FASALKAVACH [SAFE]: {crop} ({district}) normal tonight "
            f"(Dew Pt {dew_pt}C). No intervention needed."
        )
        sms_hi = (
            f"फसलकवच [सुरक्षित]: {district} ({village}) - {crop_hi} के लिए आज रात मौसम सामान्य है।"
        )

    dialect = (plot.get("dialect") or "hindi").lower()
    primary_sms = sms_en if dialect == "english" else sms_hi
    wa_link = f"https://wa.me/?text={quote(primary_sms)}"

    return {
        "sms_en": sms_en,
        "sms_hi": sms_hi,
        "primary_sms": primary_sms,
        "char_count_en": len(sms_en),
        "whatsapp_broadcast_url": wa_link,
    }


def _dispatch_sns(phone_number: str, message: str) -> dict:
    if MOCK_AWS:
        return {
            "status": "mock_dispatched",
            "phone_number": phone_number,
            "message_id": f"mock-sns-{abs(hash(phone_number + message)) % 1000000}",
            "sms_type": "Transactional",
        }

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
    return {
        "status": "dispatched",
        "phone_number": phone_number,
        "message_id": resp.get("MessageId"),
        "sms_type": "Transactional",
    }


def generate_and_dispatch_alert(plot: dict, evaluation: dict, dispatch_sms: bool = True) -> dict:
    eval_date = _now_ist().strftime("%Y-%m-%d")
    advisory = _invoke_bedrock_dual_advisory(plot, evaluation)
    audio_meta = _synthesize_and_upload_audio(
        plot.get("plot_id", "plot-demo"),
        advisory["polly_script"],
        eval_date,
    )
    sms_payload = build_sms_payload(plot, evaluation, audio_meta["audio_url"])
    sns_result = (
        _dispatch_sns(plot.get("phone_number", "+919835011201"), sms_payload["primary_sms"])
        if dispatch_sms
        else {"status": "skipped"}
    )

    return {
        "plot_id": plot.get("plot_id"),
        "risk_level": evaluation.get("risk_level"),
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
        action_hi = (
            "7PM से पहले सिंचाई"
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
