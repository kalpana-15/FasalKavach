"""Verification tests for FasalKavach backend upgrades (MOCK_AWS=true)."""

import json
import os
from pathlib import Path

os.environ["MOCK_AWS"] = "true"

from analyze_leaf_photo import triage_leaf_image  # noqa: E402
from chat_advisor import answer_fasal_salah_chat  # noqa: E402
from evaluate_frost_risk import (  # noqa: E402
    evaluate_plot_risk,
    query_plots_by_phone,
    run_scheduled_4pm_batch,
)
from log_farmer_feedback import apply_consensus_calibration, clamp_delta, record_ground_truth  # noqa: E402
from seed_data import seed_local_db  # noqa: E402
from send_voice_alert import (  # noqa: E402
    build_composite_cache_key,
    clear_advisory_cache,
    generate_and_dispatch_alert,
)


def run_all_tests() -> None:
    db = seed_local_db()
    plots = db["FasalKavach_Plots"]

    # 1. Cluster-level weather batching
    def mock_cluster_fetch(lat, lon):
        return {
            "weather_source": "unit_test_cluster",
            "hourly": {
                "time": [f"2026-12-18T{h:02d}:00" for h in range(6)],
                "temperature_2m": [5.4, 4.9, 4.3, 3.3, 3.8, 5.1],
                "relative_humidity_2m": [86, 88, 89, 91, 90, 85],
                "dew_point_2m": [3.2, 2.9, 2.5, 1.9, 2.3, 2.8],
                "wind_speed_10m": [2.2, 2.0, 2.1, 2.0, 2.4, 3.0],
                "cloud_cover": [10, 12, 10, 10, 14, 18],
                "precipitation": [0.0] * 6,
            },
        }

    batch = run_scheduled_4pm_batch(dispatch_sms=False, weather_fetcher=mock_cluster_fetch)
    assert batch["open_meteo_calls"] == batch["clusters_batched"]
    assert batch["open_meteo_calls"] < batch["evaluated_count"]

    # 2. Crop-stage sensitivity + time_to_impact_hour + rain guardrail
    mild_cold_weather = {
        "weather_source": "unit_test",
        "hourly": {
            "time": [f"2026-12-18T{h:02d}:00" for h in range(6)],
            "temperature_2m": [5.5, 4.6, 4.4, 4.5, 4.9, 6.0],
            "relative_humidity_2m": [85, 88, 89, 88, 86, 80],
            "dew_point_2m": [3.2, 2.7, 2.5, 2.6, 2.9, 3.0],
            "wind_speed_10m": [2.0] * 6,
            "cloud_cover": [10.0] * 6,
            "precipitation": [0.0] * 6,
        },
    }
    potato_tuber = {
        "plot_id": "t-1",
        "cluster_id": "nalanda-hilsa",
        "crop_type": "Potato",
        "growth_stage": "Tuber/Pod",
        "latitude": 25.3,
        "longitude": 85.2,
    }
    mustard_veg = {
        "plot_id": "t-2",
        "cluster_id": "nalanda-hilsa",
        "crop_type": "Mustard",
        "growth_stage": "Vegetative",
        "latitude": 25.3,
        "longitude": 85.2,
    }
    ev_pot = evaluate_plot_risk(potato_tuber, delta_local=0.0, cluster_weather=mild_cold_weather)
    ev_mus = evaluate_plot_risk(mustard_veg, delta_local=0.0, cluster_weather=mild_cold_weather)
    assert ev_pot["risk_level"] == "CRITICAL_FROST"
    assert ev_pot["time_to_impact_hour"] == "~1:00 AM"
    assert ev_mus["risk_level"] == "SAFE"

    ev_rain = evaluate_plot_risk(
        potato_tuber,
        delta_local=0.0,
        simulator_override={
            "temp_c": 3.0,
            "rh_pct": 88,
            "wind_kmh": 2.0,
            "cloud_cover_pct": 10,
            "precipitation_mm": 4.5,
        },
    )
    assert ev_rain["rain_guardrail_triggered"] is True
    assert "drainage" in ev_rain["safe_window"]["action_window"].lower()

    # 3. Composite-key caching + village greeting + silent SAFE
    clear_advisory_cache()
    p1 = {**plots[0], "plot_id": "p-cache-1", "crop_type": "Potato", "growth_stage": "Tuber/Pod"}
    p2 = {**plots[0], "plot_id": "p-cache-2", "farmer_name": "Other Farmer", "crop_type": "Potato", "growth_stage": "Tuber/Pod"}
    key1 = build_composite_cache_key(p1, ev_pot, eval_date="2026-12-18")
    key2 = build_composite_cache_key(p2, ev_pot, eval_date="2026-12-18")
    assert key1 == key2

    res1 = generate_and_dispatch_alert(p1, ev_pot, dispatch_sms=False)
    res2 = generate_and_dispatch_alert(p2, ev_pot, dispatch_sms=False)
    assert res1["cache_hit"] is False and res1["bedrock_called"] is True and res1["polly_called"] is True
    assert res2["cache_hit"] is True and res2["bedrock_called"] is False and res2["polly_called"] is False
    assert "किसान भाइयों" in res1["advisory"]["display_text"]
    assert res2["audio"]["short_audio_url"] == "https://fasalkavach.in/a/p-cache-2"

    res_safe = generate_and_dispatch_alert(mustard_veg, ev_mus, dispatch_sms=True)
    assert res_safe["silent"] is True and res_safe["bedrock_called"] is False and res_safe["sns"]["status"] == "skipped_safe"

    # 4. Consensus-based delta_local calibration + [-1.0, +1.0] cap
    seed_local_db()
    # Single Crop Safe tap must NOT shift delta_local
    fb1 = record_ground_truth("plot-nalanda-01", "CROP_SAFE", irrigation_done=False, previous_alert="CRITICAL_FROST")
    assert fb1["feedback"]["delta_local_after"] == fb1["feedback"]["delta_local_before"]
    assert fb1["feedback"]["consensus_met"] is False

    # Second Crop Safe tap in same cluster reaches 2/2 (>=60%) consensus -> -0.25C
    fb2 = record_ground_truth("plot-nalanda-02", "CROP_SAFE", irrigation_done=False, previous_alert="CRITICAL_FROST")
    assert fb2["feedback"]["consensus_met"] is True
    assert fb2["feedback"]["delta_local_after"] == round(fb2["feedback"]["delta_local_before"] - 0.25, 2)

    # Asymmetric safety rule: FROST_SEEN resets negative delta_local upward immediately
    fb3 = record_ground_truth("plot-nalanda-01", "FROST_SEEN", irrigation_done=False, previous_alert="CRITICAL_FROST")
    assert fb3["feedback"]["delta_local_after"] >= 0.0

    # Strict capping check
    assert clamp_delta(-2.5) == -1.0
    assert clamp_delta(2.5) == 1.0
    capped = apply_consensus_calibration(
        {"delta_local": -0.95, "morning_safe_reports": 1, "morning_frost_reports": 0},
        outcome="CROP_SAFE",
        irrigation_done=False,
        previous_alert="CRITICAL_FROST",
    )
    assert capped["delta_after"] == -1.0

    # 5. DynamoDB phone-index GSI & query helper
    schema = json.loads((Path(__file__).parent / "dynamodb_schemas.json").read_text(encoding="utf-8"))
    plots_table = next(t for t in schema["tables"] if t["TableName"] == "FasalKavach_Plots")
    gsis = {g["IndexName"]: g for g in plots_table["GlobalSecondaryIndexes"]}
    assert "phone-index" in gsis
    assert gsis["phone-index"]["KeySchema"][0]["AttributeName"] == "phone"
    assert len(query_plots_by_phone("+919835011201")) == 2

    # 6. Multi-turn Fasal Salah chat & regional dialect NLU
    chat_r1 = answer_fasal_salah_chat(
        plot=potato_tuber,
        evaluation=ev_pot,
        messages=[{"role": "user", "text": "आज पानी दीं?"}],
        language="bhojpuri",
    )
    assert chat_r1["topic"] == "irrigation"
    assert "सिंचाई" in chat_r1["reply"] or "पानी" in chat_r1["reply"]

    chat_r2 = answer_fasal_salah_chat(
        plot=potato_tuber,
        evaluation=ev_pot,
        messages=[
            {"role": "user", "text": "आज पानी दीं?"},
            {"role": "bot", "topic": chat_r1["topic"], "text": chat_r1["reply"]},
            {"role": "user", "text": "How much?"},
        ],
        language="english",
    )
    assert chat_r2["topic"] == "irrigation"
    assert "1 to 1.5 inches" in chat_r2["reply"]

    # Re-seed clean local_db.json after test mutations
    seed_local_db()
    print("ALL BACKEND UPGRADE TESTS PASSED!")


if __name__ == "__main__":
    run_all_tests()
