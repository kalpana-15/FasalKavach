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


def test_leaf_photo_triage():
    res = analyze_leaf_photo.triage_leaf_image(
        filename="frost_burn_sample.jpg",
        crop_type="Tomato",
    )
    assert res["diagnosis"] == "FROST_BURN"
    assert len(res["verdict_lines_hi"]) == 3
    assert '<break time="400ms"/>' in res["polly_script"]
