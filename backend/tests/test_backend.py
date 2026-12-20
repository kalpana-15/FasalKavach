import os
from pathlib import Path
import sys

import pytest

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

os.environ["MOCK_AWS"] = "true"

import analyze_leaf_photo
import auth
import evaluate_frost_risk
import log_farmer_feedback
import seed_data
import send_voice_alert


@pytest.fixture(autouse=True)
def fresh_local_db(tmp_path, monkeypatch):
    db_file = tmp_path / "test_local_db.json"
    monkeypatch.setattr(seed_data, "LOCAL_DB_PATH", db_file)
    seed_data.seed_local_db()
    auth._PENDING_OTPS.clear()
    evaluate_frost_risk._WEATHER_CACHE.clear()
    yield


def test_frost_blight_and_conflict_classification():
    db = seed_data.load_local_db()
    plot = db["FasalKavach_Plots"][0]

    frost = evaluate_frost_risk.evaluate_plot_risk(
        plot,
        delta_local=-0.25,
        simulator_override={"temp_c": 2.5, "rh_pct": 88, "wind_kmh": 2.0, "cloud_cover_pct": 10},
    )
    assert frost["risk_level"] == "CRITICAL_FROST"
    assert frost["blight_co_risk"] is False

    blight = evaluate_frost_risk.evaluate_plot_risk(
        plot,
        delta_local=0.0,
        simulator_override={"temp_c": 12.0, "rh_pct": 94, "wind_kmh": 4.0},
    )
    assert blight["risk_level"] == "BLIGHT_WATCH"
    assert blight["consecutive_fog_hours"] >= 4

    conflict = evaluate_frost_risk.evaluate_plot_risk(
        plot,
        delta_local=-0.25,
        simulator_override={
            "temp_c": 3.0,
            "rh_pct": 93,
            "wind_kmh": 2.2,
            "cloud_cover_pct": 12,
            "force_blight_co_risk": True,
        },
    )
    assert conflict["risk_level"] == "CRITICAL_FROST"
    assert conflict["blight_co_risk"] is True
    assert "urea" in conflict["conflict_caution"].lower()


def test_dual_dialect_and_shared_phone_grouping():
    db = seed_data.load_local_db()
    plots = db["FasalKavach_Plots"]
    bhojpuri_plot = next(p for p in plots if p["dialect"] == "bhojpuri")
    ev = evaluate_frost_risk.evaluate_plot_risk(
        bhojpuri_plot,
        simulator_override={"temp_c": 2.5, "rh_pct": 88, "wind_kmh": 2.0, "cloud_cover_pct": 10},
    )
    adv = send_voice_alert.generate_and_dispatch_alert(bhojpuri_plot, ev, dispatch_sms=True)
    assert '<break time="400ms"/>' in adv["advisory"]["polly_script"]
    assert "पड़े के खतरा बा" in adv["advisory"]["display_text"]
    assert "FASALKAVACH" in adv["sms"]["sms_en"]
    assert "फसलकवच" in adv["sms"]["sms_hi"]

    shared = [p for p in plots if p["phone_number"] == "+919835011201"]
    assert len(shared) == 2
    digests = evaluate_frost_risk.group_alerts_by_phone(
        [{"plot": p, "evaluation": ev} for p in shared],
        dispatch_sms=True,
    )
    assert len(digests) == 1
    assert digests[0]["plot_count"] == 2
    assert digests[0]["whatsapp_broadcast_url"].startswith("https://wa.me/?text=")


def test_false_positive_fatigue_and_crop_savings():
    # Single CROP_SAFE report does not prematurely shift delta_local
    res1 = log_farmer_feedback.record_ground_truth(
        plot_id="plot-samastipur-01",
        outcome="CROP_SAFE",
        irrigation_done=False,
        previous_alert="CRITICAL_FROST",
    )
    assert res1["feedback"]["fatigue_adjusted"] is False

    # Second CROP_SAFE report meets >= 60% consensus across >= 2 reports
    res2 = log_farmer_feedback.record_ground_truth(
        plot_id="plot-samastipur-01",
        outcome="CROP_SAFE",
        irrigation_done=False,
        previous_alert="CRITICAL_FROST",
    )
    assert res2["feedback"]["fatigue_adjusted"] is True
    assert res2["cluster_offset"]["delta_local"] == -0.10

    # Confirmed irrigation save on Potato plot
    res3 = log_farmer_feedback.record_ground_truth(
        plot_id="plot-nalanda-01",
        outcome="CROP_SAFE",
        irrigation_done=True,
        previous_alert="CRITICAL_FROST",
    )
    assert res3["feedback"]["savings_added_inr"] > 0


def test_three_role_otp_and_rbac_scoping():
    db = seed_data.load_local_db()
    all_plots = db["FasalKavach_Plots"]

    # Farmer OTP login
    auth.request_otp("9835011201")
    farmer_login = auth.verify_otp("+919835011201", "123456")
    farmer = auth.decode_jwt(farmer_login["token"])
    assert farmer["role"] == "FARMER"
    farmer_plots = auth.filter_plots_for_user(all_plots, farmer)
    assert len(farmer_plots) == 2  # shared household phone plots only
    assert all(p["phone_number"] == "+919835011201" for p in farmer_plots)

    # Farmer cannot create proxy plot for another phone
    meta_farmer = auth.authorize_plot_creation(
        farmer, {"phone_number": "+919999999999"}, "nalanda-hilsa"
    )
    assert meta_farmer["phone_number"] == "+919835011201"
    assert meta_farmer["registration_mode"] == "SELF"

    # Sarpanch login & Panchayat scoping
    auth.request_otp("+919835099001")
    sarpanch_login = auth.verify_otp("+919835099001", "123456")
    sarpanch = auth.decode_jwt(sarpanch_login["token"])
    assert sarpanch["role"] == "SARPANCH"
    sarpanch_plots = auth.filter_plots_for_user(all_plots, sarpanch)
    assert all(p["cluster_id"] in ("nalanda-hilsa", "nalanda-rajgir") for p in sarpanch_plots)

    # Sarpanch proxy registration succeeds inside Panchayat, fails outside
    meta_proxy = auth.authorize_plot_creation(
        sarpanch, {"phone_number": "9123456789"}, "nalanda-hilsa"
    )
    assert meta_proxy["registration_mode"] == "PROXY"
    with pytest.raises(PermissionError):
        auth.authorize_plot_creation(
            sarpanch, {"phone_number": "9123456789"}, "vaishali-hajipur"
        )

    # Admin login & Sarpanch assignment
    auth.request_otp("+919800000001")
    admin_login = auth.verify_otp("+919800000001", "123456")
    admin = auth.decode_jwt(admin_login["token"])
    assert admin["role"] == "ADMIN"
    assert len(auth.filter_plots_for_user(all_plots, admin)) == len(all_plots)

    new_sarpanch = auth.assign_sarpanch_role(
        admin_user=admin,
        phone_number="9162007733",
        name="Geeta Devi (Sarpanch)",
        assigned_cluster_ids=["vaishali-mahnar"],
        panchayat_name="Mahnar",
        district="Vaishali",
    )
    assert new_sarpanch["role"] == "SARPANCH"
    assert new_sarpanch["assigned_cluster_ids"] == ["vaishali-mahnar"]


import json

import api_handler


def test_leaf_photo_triage():
    res = analyze_leaf_photo.triage_leaf_image(
        filename="frost_burn_sample.jpg",
        crop_type="Tomato",
    )
    assert res["diagnosis"] == "FROST_BURN"
    assert len(res["verdict_lines_hi"]) == 3
    assert '<break time="400ms"/>' in res["polly_script"]


def test_api_handler_auth_plot_hydration_and_short_audio():
    # Unauthenticated GET /api/plots must fail when ALLOW_ANON_DEV=false (prod mode)
    unauth = api_handler.lambda_handler(
        {"rawPath": "/api/plots", "requestContext": {"http": {"method": "GET"}}, "headers": {}}
    )
    assert unauth["statusCode"] == 403

    # OTP login via API Gateway handler
    otp_req = api_handler.lambda_handler(
        {
            "rawPath": "/api/auth/request-otp",
            "requestContext": {"http": {"method": "POST"}},
            "body": json.dumps({"phone_number": "9835099001"}),
        }
    )
    assert otp_req["statusCode"] == 200
    assert json.loads(otp_req["body"])["dev_otp_hint"] == "123456"

    otp_ver = api_handler.lambda_handler(
        {
            "rawPath": "/api/auth/verify-otp",
            "requestContext": {"http": {"method": "POST"}},
            "body": json.dumps({"phone_number": "9835099001", "otp": "123456"}),
        }
    )
    assert otp_ver["statusCode"] == 200
    token = json.loads(otp_ver["body"])["token"]
    headers = {"Authorization": f"Bearer {token}"}

    # Sarpanch proxy-creates a plot and receives embedded baseline evaluation
    create_res = api_handler.lambda_handler(
        {
            "rawPath": "/api/plots",
            "requestContext": {"http": {"method": "POST"}},
            "headers": headers,
            "body": json.dumps(
                {
                    "farmer_name": "Proxy Farmer",
                    "phone_number": "9123456780",
                    "village": "Hilsa",
                    "district": "Nalanda",
                    "cluster_id": "nalanda-hilsa",
                    "latitude": 25.32,
                    "longitude": 85.28,
                    "crop_type": "Potato",
                    "growth_stage": "Tuber/Pod",
                }
            ),
        }
    )
    assert create_res["statusCode"] == 201
    created_body = json.loads(create_res["body"])
    assert "evaluation" in created_body["plot"]
    new_plot_id = created_body["plot"]["plot_id"]

    # Evaluate with simulator frost trigger -> persists RiskLog + short audio link
    eval_res = api_handler.lambda_handler(
        {
            "rawPath": "/api/evaluate",
            "requestContext": {"http": {"method": "POST"}},
            "headers": headers,
            "body": json.dumps(
                {
                    "plot_id": new_plot_id,
                    "simulator_override": {"temp_c": 2.5, "rh_pct": 88, "wind_kmh": 2.0, "cloud_cover_pct": 10},
                }
            ),
        }
    )
    assert eval_res["statusCode"] == 200
    eval_body = json.loads(eval_res["body"])
    assert eval_body["evaluation"]["risk_level"] == "CRITICAL_FROST"

    # GET /api/plots hydrates latest evaluation from RiskLogs onto the plot
    get_res = api_handler.lambda_handler(
        {
            "rawPath": "/api/plots",
            "requestContext": {"http": {"method": "GET"}},
            "headers": headers,
        }
    )
    assert get_res["statusCode"] == 200
    listed = json.loads(get_res["body"])["plots"]
    hydrated = next(p for p in listed if p["plot_id"] == new_plot_id)
    assert hydrated["evaluation"]["risk_level"] == "CRITICAL_FROST"

    # Short audio link GET /a/{plot_id} resolves audio URL
    audio_res = api_handler.lambda_handler(
        {
            "rawPath": f"/a/{new_plot_id}",
            "requestContext": {"http": {"method": "GET"}},
        }
    )
    assert audio_res["statusCode"] == 200
    assert ".mp3" in json.loads(audio_res["body"])["audio_url"]


def test_api_handler_chat_route():
    auth.request_otp("9835011201")
    token = auth.verify_otp("9835011201", "123456")["token"]
    chat_res = api_handler.lambda_handler(
        {
            "rawPath": "/api/chat",
            "requestContext": {"http": {"method": "POST"}},
            "headers": {"Authorization": f"Bearer {token}"},
            "body": json.dumps(
                {
                    "plot": {"crop_type": "Potato", "growth_stage": "Tuber/Pod", "village": "Hilsa"},
                    "evaluation": {"risk_level": "CRITICAL_FROST", "adjusted_t_min": 2.8},
                    "messages": [{"role": "user", "text": "Should I irrigate tonight?"}],
                    "language": "hindi",
                }
            ),
        }
    )
    assert chat_res["statusCode"] == 200
    body = json.loads(chat_res["body"])
    assert body["topic"] == "irrigation"
    assert len(body["reply"]) > 10


def test_path_b_free_plan_graceful_fallback(monkeypatch):
    import ai_providers
    import send_voice_alert

    monkeypatch.setenv("GEMINI_API_KEY", "none")
    monkeypatch.setenv("SARVAM_API_KEY", "null")
    assert ai_providers._clean_env("GEMINI_API_KEY") == ""
    assert ai_providers._clean_env("SARVAM_API_KEY") == ""

    class _MockFreePlanBotoClient:
        def invoke_model(self, **kwargs):
            raise RuntimeError("AccessDeniedException: Free plan blocked")

        def synthesize_speech(self, **kwargs):
            raise RuntimeError("AccessDeniedException: Polly blocked")

        def publish(self, **kwargs):
            raise RuntimeError("PinpointSmsVoiceV2: Subscription required")

        def get_object(self, **kwargs):
            from botocore.exceptions import ClientError

            raise ClientError({"Error": {"Code": "NoSuchKey", "Message": "Not found"}}, "GetObject")

        def put_object(self, **kwargs):
            return {"ETag": '"pathb-mock"'}

        def generate_presigned_url(self, *args, **kwargs):
            return "https://fasalkavach-voice-kalpana-2026.s3.ap-south-1.amazonaws.com/test.mp3"

    import boto3

    class _MockTable:
        def get_item(self, **kwargs):
            return {}

        def put_item(self, **kwargs):
            return {}

    monkeypatch.setattr(send_voice_alert, "MOCK_AWS", False)
    monkeypatch.setattr(send_voice_alert, "_ADVISORY_CACHE", {})
    monkeypatch.setattr(boto3, "client", lambda *a, **k: _MockFreePlanBotoClient())
    monkeypatch.setattr(boto3, "resource", lambda *a, **k: type("R", (), {"Table": lambda *ta, **tk: _MockTable()})())
    monkeypatch.setattr(send_voice_alert, "synthesize_gemini_tts", lambda *a, **k: (None, ""))
    monkeypatch.setattr(send_voice_alert, "synthesize_edge_tts_mp3", lambda *a, **k: (None, ""))
    monkeypatch.setattr(send_voice_alert, "synthesize_bhashini_tts", lambda *a, **k: (None, ""))
    monkeypatch.setattr(send_voice_alert, "synthesize_gtts_mp3", lambda *a, **k: b"ID3-fake-mp3-bytes")
    monkeypatch.setattr(send_voice_alert, "send_textbee_sms", lambda *a, **k: None)
    monkeypatch.setattr(send_voice_alert, "send_twilio_sms", lambda *a, **k: None)
    monkeypatch.setattr(send_voice_alert, "send_telegram_text", lambda *a, **k: None)
    monkeypatch.setattr(send_voice_alert, "send_telegram_audio", lambda *a, **k: None)

    sample_plot = {
        "plot_id": "p-pathb-1",
        "cluster_id": "Nalanda-PathBTest",
        "farmer_name": "Ramesh",
        "village": "Hilsa",
        "district": "Nalanda",
        "crop_type": "Potato",
        "growth_stage": "Tuber/Pod",
        "dialect": "hindi",
        "phone": "+919835011201",
    }
    sample_eval = {
        "risk_level": "CRITICAL_FROST",
        "adjusted_t_min": 2.9,
        "recommended_action": "Halki sinchai karein.",
    }
    alert = send_voice_alert.generate_and_dispatch_alert(sample_plot, sample_eval, dispatch_sms=True)
    assert alert["advisory"]["display_text"]
    assert alert["advisory"]["ai_provider"] == "template_fallback"
    assert alert["audio"]["engine"] == "gtts"
    assert alert["audio"]["voice_id"] == "gTTS-hi-IN"
    assert alert["audio"]["mock_audio"] is False
    assert alert["sns"]["status"] == "sms_skipped_free_plan"

    # When TextBee is configured, SMS alerts and OTPs dispatch via textbee_sms
    monkeypatch.setattr(
        send_voice_alert,
        "send_textbee_sms",
        lambda phone, msg: {"status": "dispatched_textbee", "phone_number": phone, "message_id": "tb-1"},
    )
    alert_tb = send_voice_alert.generate_and_dispatch_alert(sample_plot, sample_eval, dispatch_sms=True)
    assert alert_tb["sns"]["status"] == "dispatched_textbee"

    monkeypatch.setattr(auth, "MOCK_AWS", False)
    monkeypatch.setenv("OTP_FALLBACK_ECHO", "true")
    monkeypatch.setattr(auth, "send_textbee_sms", lambda *a, **k: None)
    monkeypatch.setattr(auth, "send_twilio_sms", lambda *a, **k: None)
    monkeypatch.setattr(auth, "send_telegram_text", lambda *a, **k: None)
    otp_res = auth.request_otp("9835011201")
    assert otp_res["sent"] is True
    assert otp_res["delivery_channel"] == "fallback_pending_sms"
    assert "dev_otp_hint" in otp_res

    monkeypatch.setattr(
        auth,
        "send_textbee_sms",
        lambda phone, msg: {"status": "dispatched_textbee", "phone_number": phone, "message_id": "tb-otp-1"},
    )
    otp_tb = auth.request_otp("9835011201")
    assert otp_tb["delivery_channel"] == "textbee_sms"


def test_daily_safe_sms_strict_otp_regional_tts_and_gemini_audio(monkeypatch):
    import chat_advisor
    import send_voice_alert

    # 1. Strict OTP mode: when OTP_FALLBACK_ECHO=false in live mode, never expose dev_otp_hint
    class _MockOtpTable:
        def put_item(self, **kwargs):
            return {}

    import boto3

    monkeypatch.setattr(auth, "MOCK_AWS", False)
    monkeypatch.setenv("OTP_FALLBACK_ECHO", "false")
    monkeypatch.setattr(
        boto3,
        "resource",
        lambda *a, **k: type("R", (), {"Table": lambda *ta, **tk: _MockOtpTable()})(),
    )
    monkeypatch.setattr(auth, "send_textbee_sms", lambda *a, **k: {"status": "dispatched_textbee"})
    monkeypatch.setattr(auth, "send_twilio_sms", lambda *a, **k: None)
    monkeypatch.setattr(auth, "send_telegram_text", lambda *a, **k: None)
    strict_otp = auth.request_otp("9835011201")
    assert strict_otp["delivery_channel"] == "textbee_sms"
    assert "dev_otp_hint" not in strict_otp

    # 2. Dialect-accurate polly_script (Bhojpuri & English)
    bhojpuri_plot = {
        "plot_id": "p-bho-1",
        "cluster_id": "nalanda-hilsa",
        "village": "Hilsa",
        "district": "Nalanda",
        "crop_type": "Potato",
        "growth_stage": "Tuber/Pod",
        "dialect": "bhojpuri",
    }
    adv_bho = send_voice_alert._build_mock_dual_advisory(
        bhojpuri_plot, {"risk_level": "CRITICAL_FROST", "adjusted_t_min": 2.4}
    )
    assert "प्रणाम किसान भाई लोगन" in adv_bho["polly_script"]

    # 3. Daily 4 PM SAFE SMS includes single-plot & shared-phone SAFE alerts when send_safe=True
    def warm_weather(lat, lon):
        return {
            "weather_source": "unit_test_warm",
            "hourly": {
                "time": [f"2026-12-19T{h:02d}:00" for h in range(6)],
                "temperature_2m": [11.5] * 6,
                "relative_humidity_2m": [72] * 6,
                "dew_point_2m": [6.5] * 6,
                "wind_speed_10m": [7.0] * 6,
                "cloud_cover": [40.0] * 6,
                "precipitation": [0.0] * 6,
            },
        }

    batch_safe = evaluate_frost_risk.run_scheduled_4pm_batch(
        dispatch_sms=True, weather_fetcher=warm_weather, send_safe=True
    )
    assert batch_safe["alerts_generated"] == batch_safe["evaluated_count"]
    assert len(batch_safe["household_digests"]) >= 1

    # 4. Crop voice input works via Gemini Multimodal Audio (no Sarvam/OpenAI key needed)
    monkeypatch.setattr(chat_advisor, "MOCK_AWS", False)
    monkeypatch.setattr(
        chat_advisor,
        "generate_gemini_audio_chat",
        lambda **kwargs: {
            "transcript": "क्या आज रात सिंचाई करें?",
            "reply": "आज रात पाला पड़ने की संभावना है, शाम 7 बजे से पहले हल्की सिंचाई करें।",
            "topic": "irrigation",
        },
    )
    voice_res = chat_advisor.transcribe_and_answer_audio(
        audio_bytes=b"fake-webm-audio",
        content_type="audio/webm",
        plot=bhojpuri_plot,
        evaluation={"risk_level": "CRITICAL_FROST", "adjusted_t_min": 2.4},
        language="hindi",
    )
    assert voice_res["source"] == "gemini_audio"
    assert "सिंचाई" in voice_res["transcript"]

    # 5. Live leaf triage does not return fake Late Blight when Vision AI is unavailable for real bytes
    monkeypatch.setattr(analyze_leaf_photo, "MOCK_AWS", False)
    monkeypatch.setattr(analyze_leaf_photo, "generate_gemini_json", lambda *a, **k: None)
    monkeypatch.setattr(
        boto3,
        "client",
        lambda *a, **k: type(
            "C",
            (),
            {
                "converse": lambda *ca, **ck: (_ for _ in ()).throw(RuntimeError("blocked")),
                "synthesize_speech": lambda *sa, **sk: (_ for _ in ()).throw(RuntimeError("blocked")),
                "put_object": lambda *pa, **pk: {},
                "generate_presigned_url": lambda *ga, **gk: "https://s3.example/audio.mp3",
            },
        )(),
    )
    import ai_providers
    import send_voice_alert as sva

    monkeypatch.setattr(sva, "MOCK_AWS", False)
    monkeypatch.setattr(sva, "synthesize_gemini_tts", lambda *a, **k: (None, ""))
    monkeypatch.setattr(sva, "synthesize_edge_tts_mp3", lambda *a, **k: (None, ""))
    monkeypatch.setattr(sva, "synthesize_bhashini_tts", lambda *a, **k: (None, ""))
    monkeypatch.setattr(sva, "synthesize_gtts_mp3", lambda *a, **k: b"ID3-fake")
    leaf_res = analyze_leaf_photo.triage_leaf_image(
        image_base64="aGVsbG8=",
        crop_type="Potato",
        dialect="english",
    )
    assert leaf_res["diagnosis"] == "UNRECOGNIZED"
    assert leaf_res["is_fallback"] is True

    # 6. Gemini TTS PCM->WAV header wrapping + edge_tts fallback verification
    wav_bytes = ai_providers._pcm_to_wav_bytes(b"\x00\x01" * 100, sample_rate=24000)
    assert wav_bytes[:4] == b"RIFF" and wav_bytes[8:12] == b"WAVE"
    assert ai_providers.detect_audio_content_type(wav_bytes) == "audio/wav"

    monkeypatch.setattr(sva, "synthesize_gemini_tts", lambda *a, **k: (wav_bytes, "Kore"))
    gem_audio = sva._synthesize_and_upload_audio("test/gem.wav", "<speak>test</speak>", dialect="bhojpuri")
    assert gem_audio["engine"] == "gemini_tts"
    assert gem_audio["voice_id"] == "Gemini-Kore"
    assert gem_audio["mock_audio"] is False

    monkeypatch.setattr(sva, "synthesize_gemini_tts", lambda *a, **k: (None, ""))
    monkeypatch.setattr(sva, "synthesize_edge_tts_mp3", lambda *a, **k: (b"ID3-edge", "en-IN-NeerjaNeural"))
    edge_audio = sva._synthesize_and_upload_audio("test/edge.mp3", "<speak>hello</speak>", dialect="english")
    assert edge_audio["engine"] == "edge_tts"
    assert edge_audio["voice_id"] == "en-IN-NeerjaNeural"

    # 7. Regional SMS payloads (Bhojpuri, Maithili, English) + public leaf/chat routes when ALLOW_ANON_DEV=false
    import api_handler

    sms_bho = sva.build_sms_payload(
        {**bhojpuri_plot, "dialect": "bhojpuri"},
        {"risk_level": "CRITICAL_FROST", "dew_point": 1.8, "wind_speed_kmh": 2.0},
        "https://example.com/a/p-bho-1",
    )
    assert "पड़े के खतरा बा" in sms_bho["primary_sms"]

    sms_mai = sva.build_sms_payload(
        {**bhojpuri_plot, "dialect": "maithili"},
        {"risk_level": "CRITICAL_FROST", "dew_point": 1.8, "wind_speed_kmh": 2.0},
        "https://example.com/a/p-mai-1",
    )
    assert "गिरबाक खतरा अछि" in sms_mai["primary_sms"]

    sms_en = sva.build_sms_payload(
        {**bhojpuri_plot, "dialect": "english"},
        {"risk_level": "CRITICAL_FROST", "dew_point": 1.8, "wind_speed_kmh": 2.0},
        "https://example.com/a/p-en-1",
    )
    assert "FASALKAVACH [CRITICAL FROST]" in sms_en["primary_sms"]

    monkeypatch.setattr(api_handler, "ALLOW_ANON_DEV", False)
    pub_chat = api_handler.lambda_handler(
        {
            "rawPath": "/api/chat",
            "requestContext": {"http": {"method": "POST"}},
            "headers": {},
            "body": json.dumps(
                {
                    "plot": bhojpuri_plot,
                    "evaluation": {"risk_level": "SAFE", "adjusted_t_min": 10.0},
                    "messages": [{"role": "user", "text": "Should I irrigate?"}],
                    "language": "hindi",
                }
            ),
        }
    )
    assert pub_chat["statusCode"] == 200
    pub_leaf = api_handler.lambda_handler(
        {
            "rawPath": "/api/leaf-triage",
            "requestContext": {"http": {"method": "POST"}},
            "headers": {},
            "body": json.dumps({"crop_type": "Potato", "demo_hint": "healthy"}),
        }
    )
    assert pub_leaf["statusCode"] == 200


def test_edit_and_delete_plot_with_rbac():
    import api_handler
    import json

    auth.request_otp("9835011201")
    farmer_token = auth.verify_otp("9835011201", "123456")["token"]
    farmer_headers = {"Authorization": f"Bearer {farmer_token}"}

    # Farmer can edit their own plot (plot-nalanda-01 belongs to +919835011201)
    edit_res = api_handler.lambda_handler(
        {
            "rawPath": "/api/plots/plot-nalanda-01",
            "requestContext": {"http": {"method": "PUT"}},
            "headers": farmer_headers,
            "body": json.dumps(
                {
                    "crop_type": "Tomato",
                    "growth_stage": "Flowering",
                    "dialect": "bhojpuri",
                    "area_value": 2.5,
                    "area_unit": "bigha",
                }
            ),
        }
    )
    assert edit_res["statusCode"] == 200
    updated_plot = json.loads(edit_res["body"])["plot"]
    assert updated_plot["crop_type"] == "Tomato"
    assert updated_plot["dialect"] == "bhojpuri"
    assert updated_plot["area_acres"] == 1.56

    # Farmer cannot edit someone else's plot
    forbidden = api_handler.lambda_handler(
        {
            "rawPath": "/api/plots/plot-samastipur-01",
            "requestContext": {"http": {"method": "PUT"}},
            "headers": farmer_headers,
            "body": json.dumps({"crop_type": "Peas"}),
        }
    )
    assert forbidden["statusCode"] == 403

    # Admin can delete a plot
    auth.request_otp("9800000001")
    admin_token = auth.verify_otp("9800000001", "123456")["token"]
    del_res = api_handler.lambda_handler(
        {
            "rawPath": "/api/plots/plot-samastipur-01",
            "requestContext": {"http": {"method": "DELETE"}},
            "headers": {"Authorization": f"Bearer {admin_token}"},
        }
    )
    assert del_res["statusCode"] == 200
    assert json.loads(del_res["body"])["deleted"] is True
    assert evaluate_frost_risk.get_plot_by_id("plot-samastipur-01") is None
