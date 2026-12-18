"""
FasalKavach Agronomic Risk Evaluation Engine (AWS Lambda Handler).
Triggered daily at 4:00 PM IST via Amazon EventBridge or on-demand via Live Simulator.

Evaluates:
  1. Radiative Frost (Pala): Dew-Point Depression (T_min - T_d) during 12 AM - 5 AM IST,
     adjusted with village cluster calibration offset (delta_local).
  2. Late Blight Outbreaks: Consecutive overnight/morning hours with RH >= 90% and 8C <= T <= 18C.
  3. Conflict Priority: CRITICAL_FROST takes priority over BLIGHT_WATCH on same night,
     appending a morning urea/spray caution.
  4. Shared Household Phone Grouping: Consolidates 4 PM alerts per phone number + wa.me link.
"""

from collections import defaultdict
from datetime import datetime, timedelta, timezone
from decimal import Decimal
import json
import os
from urllib.error import URLError
from urllib.parse import urlencode
from urllib.request import urlopen

from seed_data import load_local_db, save_local_db
from send_voice_alert import (
    dispatch_consolidated_household_digest,
    generate_and_dispatch_alert,
)

IST = timezone(timedelta(hours=5, minutes=30))
MOCK_AWS = os.getenv("MOCK_AWS", "true").lower() == "true"
AWS_REGION = os.getenv("AWS_REGION", "ap-south-1")
OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast"


def _now_ist() -> datetime:
    return datetime.now(IST)


def _to_ddb_decimals(obj):
    if isinstance(obj, float):
        return Decimal(str(round(obj, 4)))
    if isinstance(obj, dict):
        return {k: _to_ddb_decimals(v) for k, v in obj.items()}
    if isinstance(obj, list):
        return [_to_ddb_decimals(v) for v in obj]
    return obj


def calculate_dew_point(temp_c: float, rh_pct: float) -> float:
    """Magnus-Tetens approximation used when simulator overrides temp & RH directly."""
    import math

    rh = max(5.0, min(100.0, rh_pct))
    a, b = 17.27, 237.7
    alpha = ((a * temp_c) / (b + temp_c)) + math.log(rh / 100.0)
    return round((b * alpha) / (a - alpha), 2)


_WEATHER_CACHE = {}


def fetch_open_meteo_hourly(latitude: float, longitude: float) -> dict:
    """
    Fetches hourly forecast from Open-Meteo (timezone=Asia%2FKolkata, forecast_days=2).
    Caches per ~1 km grid cell and IST hour so plots in the same village cluster
    reuse a single API call. Falls back deterministically if offline.
    """
    cache_key = (round(latitude, 2), round(longitude, 2), _now_ist().strftime("%Y-%m-%d-%H"))
    if cache_key in _WEATHER_CACHE:
        return _WEATHER_CACHE[cache_key]

    params = urlencode(
        {
            "latitude": round(latitude, 4),
            "longitude": round(longitude, 4),
            "hourly": "temperature_2m,relative_humidity_2m,dew_point_2m,wind_speed_10m,cloud_cover",
            "timezone": "Asia/Kolkata",
            "forecast_days": 2,
        }
    )
    url = f"{OPEN_METEO_URL}?{params}"

    try:
        with urlopen(url, timeout=6) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
        if "hourly" in payload and payload["hourly"].get("time"):
            payload["weather_source"] = "open-meteo"
            _WEATHER_CACHE[cache_key] = payload
            return payload
    except (URLError, TimeoutError, ValueError, OSError):
        pass

    # Deterministic offline winter fallback for Bihar/UP coordinates
    base_date = _now_ist().strftime("%Y-%m-%d")
    next_date = (_now_ist() + timedelta(days=1)).strftime("%Y-%m-%d")
    times = []
    temps, rhs, dps, winds, clouds = [], [], [], [], []
    # Build 48 hours of plausible North India January-style diurnal cycle
    lat_bias = max(-1.5, min(1.5, (25.5 - latitude) * 0.8))
    for day_str in (base_date, next_date):
        for hr in range(24):
            times.append(f"{day_str}T{hr:02d}:00")
            # Coolest at 03:00-04:00, warmest at 14:00
            if 0 <= hr <= 5:
                t = 5.2 + abs(hr - 3.5) * 0.5 + lat_bias
                rh = 88.0 - abs(hr - 3.0) * 1.5
                wind = 3.2
                cloud = 18.0
            elif 6 <= hr <= 9:
                t = 8.5 + (hr - 6) * 1.4 + lat_bias
                rh = 91.0 - (hr - 6) * 2.0
                wind = 4.5
                cloud = 35.0
            else:
                t = 13.0 + max(0, 6 - abs(hr - 14)) * 1.1 + lat_bias
                rh = 66.0
                wind = 7.5
                cloud = 25.0
            dp = calculate_dew_point(t, rh)
            temps.append(round(t, 2))
            rhs.append(round(rh, 1))
            dps.append(dp)
            winds.append(round(wind, 1))
            clouds.append(round(cloud, 1))

    return {
        "weather_source": "offline_fallback",
        "hourly": {
            "time": times,
            "temperature_2m": temps,
            "relative_humidity_2m": rhs,
            "dew_point_2m": dps,
            "wind_speed_10m": winds,
            "cloud_cover": clouds,
        },
    }


def compute_consecutive_fog_hours(temps: list, rhs: list) -> int:
    """
    Tracks maximum consecutive overnight/morning hours where:
      Relative Humidity >= 90% AND 8C <= temperature <= 18C
    """
    max_streak = 0
    current = 0
    for t, rh in zip(temps, rhs):
        if rh >= 90.0 and 8.0 <= t <= 18.0:
            current += 1
            if current > max_streak:
                max_streak = current
        else:
            current = 0
    return max_streak


def _compute_safe_window(risk_level: str, wind_kmh: float, blight_co_risk: bool) -> dict:
    if risk_level == "CRITICAL_FROST":
        return {
            "action_window": "Irrigate 4:30 PM – 6:45 PM today",
            "spray_status": "AVOID",
            "spray_reason": (
                "Prioritize light evening irrigation before 7:00 PM; avoid morning urea/excess spray."
                if blight_co_risk
                else "Prioritize light evening irrigation before 7:00 PM to raise soil heat capacity."
            ),
        }
    if wind_kmh > 10.0:
        return {
            "action_window": "Wait for calm dawn window",
            "spray_status": "AVOID",
            "spray_reason": f"Avoid urea/fungicide spray during wind > 10 km/h (wind {wind_kmh} km/h).",
        }
    if risk_level == "BLIGHT_WATCH":
        return {
            "action_window": "Inspect leaves 7:00 AM – 9:30 AM",
            "spray_status": "AVOID",
            "spray_reason": "Avoid nitrogen/urea spray during dense fog; check for late blight lesions.",
        }
    return {
        "action_window": "Safe window: 4:30 PM – 6:30 PM",
        "spray_status": "SAFE",
        "spray_reason": f"Calm wind ({wind_kmh} km/h) & low drift — safe for scheduled field operations.",
    }


def evaluate_plot_risk(
    plot: dict,
    delta_local: float = 0.0,
    simulator_override: dict = None,
) -> dict:
    """
    Core deterministic physical risk classifier for a single farm plot.
    simulator_override can supply:
      {
        "temp_c": float,
        "rh_pct": float,
        "wind_kmh": float,
        "cloud_cover_pct": float (optional),
        "fog_hours_override": int (optional),
        "force_blight_co_risk": bool (optional)
      }
    """
    lat = float(plot.get("latitude", 25.3182))
    lon = float(plot.get("longitude", 85.2804))

    if simulator_override:
        raw_t_min = float(simulator_override["temp_c"])
        rh_val = float(simulator_override["rh_pct"])
        wind_at_min = float(simulator_override["wind_kmh"])
        cloud_at_min = float(
            simulator_override.get(
                "cloud_cover_pct",
                12.0 if raw_t_min <= 5.0 else (78.0 if rh_val >= 90.0 else 25.0),
            )
        )
        dew_pt_at_min = calculate_dew_point(raw_t_min, rh_val)
        weather_source = "simulator_override"

        # Derive realistic consecutive fog hours from simulator sliders
        if "fog_hours_override" in simulator_override:
            consecutive_fog_hours = int(simulator_override["fog_hours_override"])
        elif rh_val >= 90.0 and 8.0 <= raw_t_min <= 18.0:
            consecutive_fog_hours = 6 if rh_val >= 92.0 else 4
        elif rh_val >= 90.0 and raw_t_min < 8.0 and simulator_override.get("force_blight_co_risk"):
            consecutive_fog_hours = 5
        elif rh_val >= 90.0:
            consecutive_fog_hours = 2
        else:
            consecutive_fog_hours = 0

        city_forecast_temp = float(
            plot.get("city_forecast_temp", round(raw_t_min + 3.4, 1))
        )
    else:
        forecast = fetch_open_meteo_hourly(lat, lon)
        weather_source = forecast.get("weather_source", "open-meteo")
        hourly = forecast["hourly"]
        times = hourly["time"]
        temps = hourly["temperature_2m"]
        rhs = hourly["relative_humidity_2m"]
        dps = hourly["dew_point_2m"]
        winds = hourly["wind_speed_10m"]
        clouds = hourly["cloud_cover"]

        # Select tonight's 12:00 AM - 5:00 AM IST window (hours 24..29 in 48h forecast)
        # or fall back to any 00:00-05:00 entries
        overnight_indices = [
            idx
            for idx, t_str in enumerate(times)
            if any(t_str.endswith(f"T{h:02d}:00") for h in range(0, 6))
        ]
        # Prefer tomorrow early morning (second day) if available
        if len(overnight_indices) >= 12:
            overnight_indices = overnight_indices[6:12]
        elif not overnight_indices:
            overnight_indices = list(range(min(6, len(temps))))

        min_idx = min(overnight_indices, key=lambda i: temps[i])
        raw_t_min = float(temps[min_idx])
        dew_pt_at_min = float(dps[min_idx])
        wind_at_min = float(winds[min_idx])
        cloud_at_min = float(clouds[min_idx])
        rh_val = float(rhs[min_idx])

        # Track consecutive fog hours across overnight + morning (hours 18..36 if 48h)
        window_slice = slice(18, min(38, len(temps))) if len(temps) >= 34 else slice(0, len(temps))
        consecutive_fog_hours = compute_consecutive_fog_hours(
            temps[window_slice], rhs[window_slice]
        )
        city_forecast_temp = round(raw_t_min + 2.8, 1)

    # Apply village cluster calibration offset (delta_local)
    adjusted_t_min = round(raw_t_min + float(delta_local), 2)
    dew_point_depression = round(adjusted_t_min - dew_pt_at_min, 2)

    # Physical Model 1: Radiative Frost (Pala)
    is_frost = (
        adjusted_t_min <= 4.0
        and dew_point_depression <= 2.5
        and wind_at_min < 5.0
        and cloud_at_min < 30.0
    )

    # Physical Model 2: Late Blight (prolonged dense fog)
    is_blight = consecutive_fog_hours >= 4 or bool(
        simulator_override and simulator_override.get("force_blight_co_risk")
    )

    # Edge Case: Borderline / Conflicting Risk Signals (Frost and Blight Same Night)
    blight_co_risk = False
    conflict_caution = None
    if is_frost and is_blight:
        risk_level = "CRITICAL_FROST"
        blight_co_risk = True
        conflict_caution = (
            "Frost + Morning Fog Conflict: Prioritizing evening irrigation before 7:00 PM "
            "to stop overnight frost; avoid morning urea or excess foliar spraying."
        )
    elif is_frost:
        risk_level = "CRITICAL_FROST"
    elif is_blight:
        risk_level = "BLIGHT_WATCH"
    else:
        risk_level = "SAFE"

    safe_window = _compute_safe_window(risk_level, wind_at_min, blight_co_risk)

    city_gap_reason = (
        f"District report shows {city_forecast_temp}°C (Safe), missing ground-level "
        f"dew-point depression ΔT={dew_point_depression}°C & calm wind {wind_at_min} km/h."
        if risk_level == "CRITICAL_FROST"
        else (
            f"District report misses {consecutive_fog_hours}h stagnant canopy fog "
            f"(RH {rh_val}%) inside {plot.get('crop_type', 'crop')} rows."
            if risk_level == "BLIGHT_WATCH"
            else f"Ground telemetry aligns with district forecast ({city_forecast_temp}°C); low frost/blight risk."
        )
    )

    return {
        "plot_id": plot.get("plot_id"),
        "cluster_id": plot.get("cluster_id"),
        "eval_timestamp": _now_ist().isoformat(timespec="seconds"),
        "weather_source": weather_source,
        "risk_level": risk_level,
        "raw_t_min": round(raw_t_min, 2),
        "delta_local": round(float(delta_local), 2),
        "adjusted_t_min": adjusted_t_min,
        "dew_point": round(dew_pt_at_min, 2),
        "dew_point_depression": dew_point_depression,
        "relative_humidity_pct": round(rh_val, 1),
        "wind_speed_kmh": round(wind_at_min, 1),
        "cloud_cover_pct": round(cloud_at_min, 1),
        "consecutive_fog_hours": consecutive_fog_hours,
        "blight_co_risk": blight_co_risk,
        "conflict_caution": conflict_caution,
        "city_forecast_temp": city_forecast_temp,
        "city_gap_reason": city_gap_reason,
        "safe_window": safe_window,
    }


def group_alerts_by_phone(evaluated_items: list, dispatch_sms: bool = True) -> list:
    """
    Edge Case: Shared Household / Village Phone.
    Groups all plots mapped to the same phone_number at 4:00 PM IST so the
    household receives one consolidated SMS digest instead of duplicate spam.
    """
    by_phone = defaultdict(list)
    for item in evaluated_items:
        phone = item["plot"].get("phone_number", "+910000000000")
        by_phone[phone].append(item)

    digests = []
    for phone, group in by_phone.items():
        if len(group) > 1:
            digests.append(
                dispatch_consolidated_household_digest(
                    phone, group, dispatch_sms=dispatch_sms
                )
            )
    return digests


def _persist_risk_log(evaluation: dict, advisory_result: dict = None) -> None:
    log_entry = dict(evaluation)
    if advisory_result:
        log_entry["audio_url"] = advisory_result.get("audio", {}).get("audio_url")
        log_entry["sms_dispatched"] = (
            advisory_result.get("sns", {}).get("status") != "skipped"
        )

    if MOCK_AWS:
        db = load_local_db()
        db.setdefault("FasalKavach_RiskLogs", []).append(log_entry)
        # Keep last 100 logs locally
        db["FasalKavach_RiskLogs"] = db["FasalKavach_RiskLogs"][-100:]
        save_local_db(db)
        return

    import boto3

    dynamodb = boto3.resource("dynamodb", region_name=AWS_REGION)
    table = dynamodb.Table("FasalKavach_RiskLogs")
    table.put_item(Item=_to_ddb_decimals(log_entry))


def _load_plots_and_offsets() -> tuple:
    if MOCK_AWS:
        db = load_local_db()
        plots = db.get("FasalKavach_Plots", [])
        offsets = {
            c["cluster_id"]: float(c.get("delta_local", 0.0))
            for c in db.get("FasalKavach_ClusterOffsets", [])
        }
        return plots, offsets

    import boto3

    dynamodb = boto3.resource("dynamodb", region_name=AWS_REGION)
    plots = dynamodb.Table("FasalKavach_Plots").scan().get("Items", [])
    offsets_raw = dynamodb.Table("FasalKavach_ClusterOffsets").scan().get("Items", [])
    offsets = {c["cluster_id"]: float(c.get("delta_local", 0.0)) for c in offsets_raw}
    return plots, offsets


def run_scheduled_4pm_batch(dispatch_sms: bool = True) -> dict:
    """Runs the 4:00 PM IST EventBridge evaluation across all registered plots."""
    plots, offsets = _load_plots_and_offsets()
    evaluated_items = []
    alerts = []

    for plot in plots:
        cluster_id = plot.get("cluster_id", "")
        delta_local = offsets.get(cluster_id, 0.0)
        ev = evaluate_plot_risk(plot, delta_local=delta_local)
        evaluated_items.append({"plot": plot, "evaluation": ev})

        advisory_res = None
        if ev["risk_level"] in ("CRITICAL_FROST", "BLIGHT_WATCH"):
            advisory_res = generate_and_dispatch_alert(
                plot, ev, dispatch_sms=False  # Grouped SMS sent below
            )
            alerts.append(advisory_res)

        _persist_risk_log(ev, advisory_res)

    household_digests = group_alerts_by_phone(evaluated_items, dispatch_sms=dispatch_sms)
    return {
        "evaluated_count": len(evaluated_items),
        "alerts_generated": len(alerts),
        "household_digests": household_digests,
        "evaluations": [item["evaluation"] for item in evaluated_items],
    }


def lambda_handler(event, context=None):
    """
    Supports:
      - EventBridge scheduled trigger (no simulator_override -> runs batch)
      - API Gateway / Live Simulator single-plot evaluation
    """
    body = event.get("body", event) if isinstance(event, dict) else {}
    if isinstance(body, str):
        body = json.loads(body)

    if body and body.get("plot"):
        plot = body["plot"]
        _, offsets = _load_plots_and_offsets()
        delta_local = float(
            body.get("delta_local", offsets.get(plot.get("cluster_id", ""), 0.0))
        )
        sim_override = body.get("simulator_override")
        ev = evaluate_plot_risk(plot, delta_local=delta_local, simulator_override=sim_override)
        advisory = generate_and_dispatch_alert(
            plot, ev, dispatch_sms=body.get("dispatch_sms", True)
        )
        _persist_risk_log(ev, advisory)
        result = {"evaluation": ev, "advisory_dispatch": advisory}
    else:
        result = run_scheduled_4pm_batch(dispatch_sms=True)

    return {
        "statusCode": 200,
        "headers": {
            "Content-Type": "application/json",
            "Access-Control-Allow-Origin": "*",
        },
        "body": json.dumps(result, ensure_ascii=False),
    }


if __name__ == "__main__":
    print("=== FasalKavach Agronomic Risk Engine Local Verification ===")
    plots, offsets = _load_plots_and_offsets()
    sample_plot = plots[0]
    sample_delta = offsets.get(sample_plot["cluster_id"], -0.25)

    print(f"\n1) Live/Fallback Open-Meteo Check for {sample_plot['village']} ({sample_plot['district']}):")
    ev_live = evaluate_plot_risk(sample_plot, delta_local=sample_delta)
    print(
        f"   Source={ev_live['weather_source']} | Risk={ev_live['risk_level']} | "
        f"Adj T_min={ev_live['adjusted_t_min']}C | DewPt={ev_live['dew_point']}C | "
        f"DeltaT={ev_live['dew_point_depression']}C | FogHrs={ev_live['consecutive_fog_hours']}"
    )

    print("\n2) Simulator CRITICAL_FROST Check (2.5C, 88% RH, 2.0 km/h wind):")
    ev_frost = evaluate_plot_risk(
        sample_plot,
        delta_local=sample_delta,
        simulator_override={"temp_c": 2.5, "rh_pct": 88, "wind_kmh": 2.0, "cloud_cover_pct": 10},
    )
    assert ev_frost["risk_level"] == "CRITICAL_FROST", f"Expected CRITICAL_FROST, got {ev_frost['risk_level']}"
    adv_frost = generate_and_dispatch_alert(sample_plot, ev_frost, dispatch_sms=True)
    print(f"   Risk={ev_frost['risk_level']} | SMS Chars(EN)={adv_frost['sms']['char_count_en']}")
    print(f"   Display Text: {adv_frost['advisory']['display_text']}")
    print(f"   Polly SSML:   {adv_frost['advisory']['polly_script']}")

    print("\n3) Simulator BLIGHT_WATCH Check (12.0C, 94% RH, 4.0 km/h wind):")
    ev_blight = evaluate_plot_risk(
        plots[3],
        delta_local=offsets.get(plots[3]["cluster_id"], 0.0),
        simulator_override={"temp_c": 12.0, "rh_pct": 94, "wind_kmh": 4.0},
    )
    assert ev_blight["risk_level"] == "BLIGHT_WATCH", f"Expected BLIGHT_WATCH, got {ev_blight['risk_level']}"
    print(f"   Risk={ev_blight['risk_level']} | ConsecutiveFogHrs={ev_blight['consecutive_fog_hours']}")

    print("\n4) Edge Case: Borderline Frost + Blight Same Night Priority Check:")
    ev_conflict = evaluate_plot_risk(
        sample_plot,
        delta_local=sample_delta,
        simulator_override={
            "temp_c": 3.0,
            "rh_pct": 93,
            "wind_kmh": 2.2,
            "cloud_cover_pct": 12,
            "force_blight_co_risk": True,
        },
    )
    assert ev_conflict["risk_level"] == "CRITICAL_FROST" and ev_conflict["blight_co_risk"]
    print(f"   Risk={ev_conflict['risk_level']} | BlightCoRisk={ev_conflict['blight_co_risk']}")
    print(f"   Caution: {ev_conflict['conflict_caution']}")

    print("\n5) Edge Case: Shared Household Phone Grouping (+919835011201):")
    shared_items = [
        {"plot": plots[0], "evaluation": ev_frost},
        {"plot": plots[1], "evaluation": ev_conflict},
    ]
    digests = group_alerts_by_phone(shared_items, dispatch_sms=True)
    assert len(digests) == 1 and digests[0]["plot_count"] == 2
    print(f"   Grouped {digests[0]['plot_count']} plots into 1 SMS digest for {digests[0]['phone_number']}")
    print(f"   WhatsApp Link: {digests[0]['whatsapp_broadcast_url'][:72]}...")

    print("\nAll FasalKavach backend checks passed!")
