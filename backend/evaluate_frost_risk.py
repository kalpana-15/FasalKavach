"""
FasalKavach Agronomic Risk Evaluation Engine (AWS Lambda Handler).
Triggered daily at 4:00 PM IST via Amazon EventBridge or on-demand via Live Simulator.

Evaluates:
  1. Cluster-Level Weather Batching: Fetches Open-Meteo hourly forecast ONCE per village
     cluster (including precipitation) and evaluates all plots in that cluster in memory.
  2. Radiative Frost (Pala) + Crop-Stage Sensitivity: Applies CROP_STAGE_OFFSETS and
     computes time_to_impact_hour (first overnight 12 AM - 5 AM hour hitting frost criteria).
  3. Soil-Moisture / Rain Guardrail: Suppresses evening irrigation advice when precipitation
     exceeds 2.0 mm and issues a field drainage caution instead.
  4. Late Blight Outbreaks: Consecutive overnight/morning hours with RH >= 90% and 8C <= T <= 18C.
  5. Conflict Priority & Shared Phone Grouping: CRITICAL_FROST prioritized over BLIGHT_WATCH.
"""

from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from decimal import Decimal
import json
import math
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
SEND_SAFE_DAILY_SMS = os.getenv("SEND_SAFE_DAILY_SMS", "false").lower() == "true"

BASE_FROST_THRESHOLD_C = 4.0
RAIN_GUARDRAIL_MM = 2.0

# Crop-stage frost sensitivity offsets (+0.5C to +1.0C triggers earlier on sensitive stages)
CROP_STAGE_OFFSETS = {
    ("Potato", "Tuber/Pod"): 0.8,
    ("Potato", "Tuber"): 0.8,
    ("Potato", "Flowering"): 0.6,
    ("Potato", "Seedling"): 0.5,
    ("Potato", "Vegetative"): 0.2,
    ("Tomato", "Flowering"): 1.0,
    ("Tomato", "Tuber/Pod"): 1.0,
    ("Tomato", "Fruit"): 1.0,
    ("Tomato", "Seedling"): 0.8,
    ("Tomato", "Vegetative"): 0.4,
    ("Peas", "Flowering"): 0.7,
    ("Peas", "Tuber/Pod"): 0.7,
    ("Peas", "Pod"): 0.7,
    ("Peas", "Seedling"): 0.4,
    ("Peas", "Vegetative"): 0.2,
    ("Mustard", "Flowering"): 0.3,
    ("Mustard", "Tuber/Pod"): 0.3,
    ("Mustard", "Seedling"): 0.2,
    ("Mustard", "Vegetative"): 0.0,
}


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


def get_crop_stage_sensitivity(crop_type: str, growth_stage: str) -> float:
    """Returns frost-threshold sensitivity boost (C) for a given crop and growth stage."""
    crop = (crop_type or "Potato").strip()
    stage = (growth_stage or "Vegetative").strip()
    if (crop, stage) in CROP_STAGE_OFFSETS:
        return CROP_STAGE_OFFSETS[(crop, stage)]
    # Partial stage keyword matching (e.g., "Tuber" matches "Tuber/Pod", "Fruit" matches Tomato)
    stage_lower = stage.lower()
    for (c_key, s_key), offset in CROP_STAGE_OFFSETS.items():
        if c_key.lower() == crop.lower() and s_key.lower() in stage_lower:
            return offset
    return 0.0


def calculate_dew_point(temp_c: float, rh_pct: float) -> float:
    """Magnus-Tetens approximation used when simulator overrides temp & RH directly."""
    rh = max(5.0, min(100.0, rh_pct))
    a, b = 17.27, 237.7
    alpha = ((a * temp_c) / (b + temp_c)) + math.log(rh / 100.0)
    return round((b * alpha) / (a - alpha), 2)


_WEATHER_CACHE = {}


def _format_impact_hour(time_str: str) -> str:
    """Formats an ISO hour string like '2026-12-18T02:00' into '~2:00 AM'."""
    try:
        hour_part = int(time_str.split("T")[1].split(":")[0])
    except (IndexError, ValueError):
        return "~3:00 AM"
    if hour_part == 0:
        return "~12:00 AM"
    if hour_part < 12:
        return f"~{hour_part}:00 AM"
    if hour_part == 12:
        return "~12:00 PM"
    return f"~{hour_part - 12}:00 PM"


def fetch_open_meteo_hourly(latitude: float, longitude: float) -> dict:
    """
    Fetches hourly forecast from Open-Meteo (timezone=Asia/Kolkata, forecast_days=2),
    including precipitation for soil-moisture irrigation guardrails.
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
            "hourly": "temperature_2m,relative_humidity_2m,dew_point_2m,wind_speed_10m,cloud_cover,precipitation",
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
    temps, rhs, dps, winds, clouds, precips = [], [], [], [], [], []
    lat_bias = max(-1.5, min(1.5, (25.5 - latitude) * 0.8))
    for day_str in (base_date, next_date):
        for hr in range(24):
            times.append(f"{day_str}T{hr:02d}:00")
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
            precips.append(0.0)

    return {
        "weather_source": "offline_fallback",
        "hourly": {
            "time": times,
            "temperature_2m": temps,
            "relative_humidity_2m": rhs,
            "dew_point_2m": dps,
            "wind_speed_10m": winds,
            "cloud_cover": clouds,
            "precipitation": precips,
        },
    }


def _cluster_key_for_plot(plot: dict) -> str:
    cluster_id = (plot.get("cluster_id") or "").strip()
    if cluster_id:
        return cluster_id
    lat = round(float(plot.get("latitude", 25.3182)), 2)
    lon = round(float(plot.get("longitude", 85.2804)), 2)
    return f"grid-{lat}-{lon}"


def fetch_cluster_weather_batch(plots: list, fetcher=None) -> tuple[dict, int]:
    """
    Groups plots by cluster_id (or rounded lat/lng grid) and fetches Open-Meteo
    hourly weather ONCE per unique cluster.
    Returns (cluster_weather_map, api_call_count).
    """
    fetch_fn = fetcher or fetch_open_meteo_hourly
    clusters = defaultdict(list)
    for plot in plots:
        clusters[_cluster_key_for_plot(plot)].append(plot)

    cluster_weather = {}
    api_calls = 0
    for cluster_key, cluster_plots in clusters.items():
        avg_lat = sum(float(p.get("latitude", 25.3182)) for p in cluster_plots) / len(cluster_plots)
        avg_lon = sum(float(p.get("longitude", 85.2804)) for p in cluster_plots) / len(cluster_plots)
        cluster_weather[cluster_key] = fetch_fn(avg_lat, avg_lon)
        api_calls += 1

    return cluster_weather, api_calls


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


def _compute_safe_window(
    risk_level: str,
    wind_kmh: float,
    blight_co_risk: bool,
    rain_guardrail_triggered: bool = False,
    precipitation_mm: float = 0.0,
) -> dict:
    if risk_level == "CRITICAL_FROST":
        if rain_guardrail_triggered:
            return {
                "action_window": "Ensure field drainage · Avoid irrigation today",
                "spray_status": "AVOID",
                "spray_reason": (
                    f"Rain/soil moisture ({precipitation_mm:.1f} mm > 2 mm) detected — "
                    "do NOT irrigate; clear field drainage channels to avoid waterlogging."
                ),
            }
        return {
            "action_window": "Irrigate 4:30 PM – 6:45 PM today",
            "spray_status": "AVOID",
            "spray_reason": (
                "Prioritize light evening irrigation before 7:00 PM; avoid morning urea/excess spray."
                if blight_co_risk
                else "Prioritize light evening irrigation before 7:00 PM to raise soil heat capacity."
            ),
        }
    if rain_guardrail_triggered:
        return {
            "action_window": "Ensure drainage · Hold irrigation & sprays",
            "spray_status": "AVOID",
            "spray_reason": (
                f"Significant precipitation ({precipitation_mm:.1f} mm > 2 mm) — "
                "avoid irrigation and foliar spraying until excess moisture drains."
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
    cluster_weather: dict = None,
) -> dict:
    """
    Core deterministic physical risk classifier for a single farm plot.
    Accepts pre-fetched `cluster_weather` so cluster batch runs avoid duplicate API calls.
    """
    lat = float(plot.get("latitude", 25.3182))
    lon = float(plot.get("longitude", 85.2804))
    crop_type = plot.get("crop_type", "Potato")
    growth_stage = plot.get("growth_stage", "Vegetative")

    stage_offset = get_crop_stage_sensitivity(crop_type, growth_stage)
    frost_threshold_c = round(BASE_FROST_THRESHOLD_C + stage_offset, 2)
    time_to_impact_hour = None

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
        precipitation_mm = round(float(simulator_override.get("precipitation_mm", 0.0)), 2)
        dew_pt_at_min = calculate_dew_point(raw_t_min, rh_val)
        weather_source = "simulator_override"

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
        forecast = cluster_weather or fetch_open_meteo_hourly(lat, lon)
        weather_source = forecast.get("weather_source", "open-meteo")
        hourly = forecast["hourly"]
        times = hourly["time"]
        temps = hourly["temperature_2m"]
        rhs = hourly["relative_humidity_2m"]
        dps = hourly["dew_point_2m"]
        winds = hourly["wind_speed_10m"]
        clouds = hourly["cloud_cover"]
        precips = hourly.get("precipitation") or [0.0] * len(times)

        overnight_indices = [
            idx
            for idx, t_str in enumerate(times)
            if any(t_str.endswith(f"T{h:02d}:00") for h in range(0, 6))
        ]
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

        # Sum recent + forecast precipitation up through morning window
        precip_end = min(len(precips), (overnight_indices[-1] + 1) if overnight_indices else len(precips))
        precipitation_mm = round(sum(float(p or 0.0) for p in precips[:precip_end]), 2)

        # Find FIRST overnight hour (12 AM - 5 AM) meeting frost threshold & dew-point depression
        for idx in overnight_indices:
            adj_h = float(temps[idx]) + float(delta_local)
            dp_dep_h = adj_h - float(dps[idx])
            if (
                adj_h <= frost_threshold_c
                and dp_dep_h <= 2.5
                and float(winds[idx]) < 5.0
                and float(clouds[idx]) < 30.0
            ):
                time_to_impact_hour = _format_impact_hour(times[idx])
                break

        window_slice = slice(18, min(38, len(temps))) if len(temps) >= 34 else slice(0, len(temps))
        consecutive_fog_hours = compute_consecutive_fog_hours(
            temps[window_slice], rhs[window_slice]
        )
        city_forecast_temp = round(raw_t_min + 2.8, 1)

    # Apply village cluster calibration offset (delta_local)
    adjusted_t_min = round(raw_t_min + float(delta_local), 2)
    dew_point_depression = round(adjusted_t_min - dew_pt_at_min, 2)

    # Physical Model 1: Radiative Frost (Pala) using crop-stage adjusted threshold
    is_frost = (
        adjusted_t_min <= frost_threshold_c
        and dew_point_depression <= 2.5
        and wind_at_min < 5.0
        and cloud_at_min < 30.0
    )

    if is_frost and time_to_impact_hour is None:
        time_to_impact_hour = (
            simulator_override.get("time_to_impact_hour", "~3:00 AM")
            if simulator_override
            else "~3:00 AM"
        )

    # Physical Model 2: Late Blight (prolonged dense fog)
    is_blight = consecutive_fog_hours >= 4 or bool(
        simulator_override and simulator_override.get("force_blight_co_risk")
    )

    # Soil-Moisture / Rain Guardrail (> 2.0 mm suppresses evening irrigation)
    rain_guardrail_triggered = precipitation_mm > RAIN_GUARDRAIL_MM

    # Edge Case: Borderline / Conflicting Risk Signals (Frost and Blight Same Night)
    blight_co_risk = False
    conflict_caution = None
    if is_frost and is_blight:
        risk_level = "CRITICAL_FROST"
        blight_co_risk = True
        conflict_caution = (
            "Frost + Morning Fog Conflict: Prioritizing frost protection while avoiding morning urea/excess spraying."
            if rain_guardrail_triggered
            else "Frost + Morning Fog Conflict: Prioritizing evening irrigation before 7:00 PM "
            "to stop overnight frost; avoid morning urea or excess foliar spraying."
        )
    elif is_frost:
        risk_level = "CRITICAL_FROST"
    elif is_blight:
        risk_level = "BLIGHT_WATCH"
    else:
        risk_level = "SAFE"

    safe_window = _compute_safe_window(
        risk_level,
        wind_at_min,
        blight_co_risk,
        rain_guardrail_triggered=rain_guardrail_triggered,
        precipitation_mm=precipitation_mm,
    )

    impact_note = f" (Impact {time_to_impact_hour})" if time_to_impact_hour else ""
    city_gap_reason = (
        f"District report shows {city_forecast_temp}°C (Safe), missing ground-level "
        f"dew-point depression ΔT={dew_point_depression}°C & calm wind {wind_at_min} km/h{impact_note}."
        if risk_level == "CRITICAL_FROST"
        else (
            f"District report misses {consecutive_fog_hours}h stagnant canopy fog "
            f"(RH {rh_val}%) inside {crop_type} rows."
            if risk_level == "BLIGHT_WATCH"
            else f"Ground telemetry aligns with district forecast ({city_forecast_temp}°C); low frost/blight risk."
        )
    )

    return {
        "plot_id": plot.get("plot_id"),
        "cluster_id": plot.get("cluster_id"),
        "eval_timestamp": _now_ist().isoformat(timespec="milliseconds"),
        "weather_source": weather_source,
        "risk_level": risk_level,
        "raw_t_min": round(raw_t_min, 2),
        "delta_local": round(float(delta_local), 2),
        "adjusted_t_min": adjusted_t_min,
        "crop_stage_offset": stage_offset,
        "frost_threshold_c": frost_threshold_c,
        "time_to_impact_hour": time_to_impact_hour,
        "dew_point": round(dew_pt_at_min, 2),
        "dew_point_depression": dew_point_depression,
        "relative_humidity_pct": round(rh_val, 1),
        "wind_speed_kmh": round(wind_at_min, 1),
        "cloud_cover_pct": round(cloud_at_min, 1),
        "precipitation_mm": precipitation_mm,
        "rain_guardrail_triggered": rain_guardrail_triggered,
        "consecutive_fog_hours": consecutive_fog_hours,
        "blight_co_risk": blight_co_risk,
        "conflict_caution": conflict_caution,
        "city_forecast_temp": city_forecast_temp,
        "city_gap_reason": city_gap_reason,
        "safe_window": safe_window,
    }


def group_alerts_by_phone(
    evaluated_items: list,
    dispatch_sms: bool = True,
    send_safe: bool | None = None,
) -> list:
    """
    Edge Case: Shared Household / Village Phone.
    Groups all plots mapped to the same phone at 4:00 PM IST so multi-plot households
    receive one consolidated SMS digest instead of duplicate spam.
    Includes all-SAFE households when send_safe / SEND_SAFE_DAILY_SMS is True.
    """
    include_safe = SEND_SAFE_DAILY_SMS if send_safe is None else bool(send_safe)
    by_phone = defaultdict(list)
    for item in evaluated_items:
        phone = item["plot"].get("phone") or item["plot"].get("phone_number") or "+910000000000"
        by_phone[phone].append(item)

    digests = []
    for phone, group in by_phone.items():
        has_active_risk = any(
            item["evaluation"].get("risk_level") in ("CRITICAL_FROST", "BLIGHT_WATCH")
            for item in group
        )
        if len(group) > 1 and (has_active_risk or include_safe):
            digests.append(
                dispatch_consolidated_household_digest(
                    phone, group, dispatch_sms=dispatch_sms
                )
            )
    return digests


def query_plots_by_phone(phone_number: str) -> list:
    """
    Looks up plots linked to a phone number.
    In live AWS mode, uses DynamoDB GSI 'phone-index' (Partition Key: phone) Query instead of Scan.
    """
    if MOCK_AWS:
        db = load_local_db()
        target_tail = "".join(ch for ch in str(phone_number) if ch.isdigit())[-10:]
        return [
            p
            for p in db.get("FasalKavach_Plots", [])
            if "".join(ch for ch in str(p.get("phone") or p.get("phone_number", "")) if ch.isdigit())[-10:]
            == target_tail
        ]

    import boto3
    from boto3.dynamodb.conditions import Key

    dynamodb = boto3.resource("dynamodb", region_name=AWS_REGION)
    table = dynamodb.Table("FasalKavach_Plots")
    resp = table.query(
        IndexName="phone-index",
        KeyConditionExpression=Key("phone").eq(phone_number),
    )
    return resp.get("Items", [])


def _from_ddb_decimals(obj):
    if isinstance(obj, Decimal):
        return int(obj) if obj % 1 == 0 else float(obj)
    if isinstance(obj, dict):
        return {k: _from_ddb_decimals(v) for k, v in obj.items()}
    if isinstance(obj, list):
        return [_from_ddb_decimals(v) for v in obj]
    return obj


def _persist_risk_log(evaluation: dict, advisory_result: dict = None) -> None:
    log_entry = dict(evaluation)
    if advisory_result:
        audio = advisory_result.get("audio") or {}
        adv = advisory_result.get("advisory") or {}
        log_entry["audio_url"] = audio.get("audio_url")
        log_entry["s3_key"] = audio.get("s3_key")
        log_entry["short_audio_url"] = audio.get("short_audio_url")
        log_entry["mock_audio"] = audio.get("mock_audio", True)
        log_entry["audio_engine"] = audio.get("engine")
        if adv.get("display_text"):
            log_entry["display_text"] = adv.get("display_text")
        if adv.get("dialect"):
            log_entry["advisory_dialect"] = adv.get("dialect")
        log_entry["sms_dispatched"] = (
            advisory_result.get("sns", {}).get("status") not in ("skipped", "skipped_safe")
        )

    if MOCK_AWS:
        db = load_local_db()
        db.setdefault("FasalKavach_RiskLogs", []).append(log_entry)
        db["FasalKavach_RiskLogs"] = db["FasalKavach_RiskLogs"][-200:]
        save_local_db(db)
        return

    import boto3

    dynamodb = boto3.resource("dynamodb", region_name=AWS_REGION)
    table = dynamodb.Table("FasalKavach_RiskLogs")
    table.put_item(Item=_to_ddb_decimals(log_entry))


def get_plot_by_id(plot_id: str) -> dict | None:
    if MOCK_AWS:
        db = load_local_db()
        return next((p for p in db.get("FasalKavach_Plots", []) if p.get("plot_id") == plot_id), None)

    import boto3

    dynamodb = boto3.resource("dynamodb", region_name=AWS_REGION)
    item = dynamodb.Table("FasalKavach_Plots").get_item(Key={"plot_id": plot_id}).get("Item")
    return _from_ddb_decimals(item) if item else None


def load_dashboard_state_for_user(user: dict) -> dict:
    """
    Loads plots, cluster offsets, and feedback history (from local_db or DynamoDB),
    merges each plot's latest RiskLog evaluation, and filters by user role.
    """
    from auth import filter_plots_for_user

    if MOCK_AWS:
        db = load_local_db()
        all_plots = db.get("FasalKavach_Plots", [])
        all_offsets = db.get("FasalKavach_ClusterOffsets", [])
        all_feedback = db.get("FasalKavach_Feedback", [])
        all_logs = db.get("FasalKavach_RiskLogs", [])
    else:
        import boto3

        dynamodb = boto3.resource("dynamodb", region_name=AWS_REGION)
        all_plots = _from_ddb_decimals(dynamodb.Table("FasalKavach_Plots").scan().get("Items", []))
        all_offsets = _from_ddb_decimals(dynamodb.Table("FasalKavach_ClusterOffsets").scan().get("Items", []))
        all_feedback = _from_ddb_decimals(dynamodb.Table("FasalKavach_Feedback").scan().get("Items", []))
        all_logs = _from_ddb_decimals(dynamodb.Table("FasalKavach_RiskLogs").scan().get("Items", []))

    latest_by_plot = {}
    for entry in all_logs:
        pid = entry.get("plot_id")
        if not pid:
            continue
        prev = latest_by_plot.get(pid)
        if not prev or entry.get("eval_timestamp", "") >= prev.get("eval_timestamp", ""):
            latest_by_plot[pid] = entry

    enriched_plots = []
    for plot in filter_plots_for_user(all_plots, user):
        p_copy = dict(plot)
        if p_copy.get("plot_id") in latest_by_plot:
            p_copy["evaluation"] = latest_by_plot[p_copy["plot_id"]]
        enriched_plots.append(p_copy)

    visible_clusters = {p.get("cluster_id") for p in enriched_plots}
    role = (user.get("role") or "FARMER").upper()
    if role == "ADMIN":
        scoped_offsets = all_offsets
    elif role == "SARPANCH":
        allowed = set(user.get("assigned_cluster_ids") or [])
        scoped_offsets = [c for c in all_offsets if c.get("cluster_id") in allowed]
    else:
        scoped_offsets = [c for c in all_offsets if c.get("cluster_id") in visible_clusters]

    visible_plot_ids = {p.get("plot_id") for p in enriched_plots}
    scoped_feedback = (
        all_feedback
        if role == "ADMIN"
        else [f for f in all_feedback if f.get("plot_id") in visible_plot_ids]
    )
    scoped_feedback = sorted(
        scoped_feedback, key=lambda x: x.get("reported_at", ""), reverse=True
    )
    total_savings = sum(int(c.get("estimated_savings_inr", 0)) for c in scoped_offsets)

    return {
        "role": role,
        "plots": enriched_plots,
        "cluster_offsets": scoped_offsets,
        "feedback_history": scoped_feedback,
        "total_estimated_savings_inr": total_savings,
    }


def create_plot_record(user: dict, body: dict) -> dict:
    """
    Creates a new plot in DynamoDB (or local_db.json), runs baseline risk check,
    persists baseline evaluation to RiskLogs, and returns `plot` with `evaluation` embedded.
    """
    import uuid
    from auth import authorize_plot_creation

    area_val = float(body.get("area_value", 1.0))
    area_unit = (body.get("area_unit") or "bigha").lower()
    area_acres = round(area_val * 0.625, 2) if area_unit == "bigha" else round(area_val, 2)
    district = body.get("district", "Nalanda")
    village = body.get("village", "Hilsa")
    cluster_id = (
        body.get("cluster_id")
        or f"{district.lower().replace(' ', '-')}-{village.lower().replace(' ', '-')}"
    )

    auth_payload = dict(body)
    if "phone_number" not in auth_payload and body.get("phone"):
        auth_payload["phone_number"] = body["phone"]
    auth_meta = authorize_plot_creation(user, auth_payload, cluster_id)

    new_plot = {
        "plot_id": f"plot-{uuid.uuid4().hex[:6]}",
        "farmer_name": body["farmer_name"],
        "phone": auth_meta["phone_number"],
        "phone_number": auth_meta["phone_number"],
        "land_name": body.get("land_name", ""),
        "village": village,
        "district": district,
        "state": body.get("state", "Bihar"),
        "pin_code": body.get("pin_code", "801302"),
        "cluster_id": cluster_id,
        "latitude": float(body["latitude"]),
        "longitude": float(body["longitude"]),
        "crop_type": body.get("crop_type", "Potato"),
        "growth_stage": body.get("growth_stage", "Vegetative"),
        "area_value": area_val,
        "area_unit": area_unit,
        "area_acres": area_acres,
        "dialect": (body.get("dialect") or "hindi").lower(),
        "access_type": body.get("access_type", "individual"),
        "city_forecast_temp": 8.0,
        "registered_by_user_id": auth_meta["registered_by_user_id"],
        "registered_by_role": auth_meta["registered_by_role"],
        "registration_mode": auth_meta["registration_mode"],
        "created_at": _now_ist().isoformat(timespec="seconds"),
    }

    cluster_delta = 0.0
    if MOCK_AWS:
        db = load_local_db()
        db.setdefault("FasalKavach_Plots", []).append(new_plot)
        offsets = db.setdefault("FasalKavach_ClusterOffsets", [])
        existing_cluster = next((c for c in offsets if c["cluster_id"] == cluster_id), None)
        if existing_cluster:
            cluster_delta = float(existing_cluster.get("delta_local", 0.0))
        else:
            offsets.append(
                {
                    "cluster_id": cluster_id,
                    "district": district,
                    "block": village,
                    "delta_local": 0.0,
                    "consecutive_false_positives": 0,
                    "total_reports": 0,
                    "frost_confirmed_count": 0,
                    "estimated_savings_inr": 0,
                    "updated_at": _now_ist().isoformat(timespec="seconds"),
                }
            )
        save_local_db(db)
    else:
        import boto3

        dynamodb = boto3.resource("dynamodb", region_name=AWS_REGION)
        dynamodb.Table("FasalKavach_Plots").put_item(Item=_to_ddb_decimals(new_plot))
        offsets_table = dynamodb.Table("FasalKavach_ClusterOffsets")
        existing_cluster = offsets_table.get_item(Key={"cluster_id": cluster_id}).get("Item")
        if existing_cluster:
            cluster_delta = float(existing_cluster.get("delta_local", 0.0))
        else:
            offsets_table.put_item(
                Item=_to_ddb_decimals(
                    {
                        "cluster_id": cluster_id,
                        "district": district,
                        "block": village,
                        "delta_local": 0.0,
                        "consecutive_false_positives": 0,
                        "total_reports": 0,
                        "frost_confirmed_count": 0,
                        "estimated_savings_inr": 0,
                        "updated_at": _now_ist().isoformat(timespec="seconds"),
                    }
                )
            )

    baseline_eval = evaluate_plot_risk(new_plot, delta_local=cluster_delta)
    advisory = generate_and_dispatch_alert(new_plot, baseline_eval, dispatch_sms=False)
    _persist_risk_log(baseline_eval, advisory)

    return {
        "plot": {**new_plot, "evaluation": baseline_eval},
        "evaluation": baseline_eval,
        "advisory_dispatch": advisory,
    }


def update_plot_record(user: dict, plot_id: str, body: dict) -> dict:
    """
    Updates an existing plot's registered details in DynamoDB (or local_db.json),
    enforces role-based access via can_access_plot, re-evaluates baseline risk,
    and returns `{ "plot": { ...updated_plot, "evaluation": baseline_eval }, "evaluation": baseline_eval }`.
    """
    from auth import can_access_plot, normalize_phone

    existing = get_plot_by_id(plot_id)
    if not existing:
        raise ValueError(f"Unknown plot_id: {plot_id}")
    if not can_access_plot(user, existing):
        raise PermissionError("You do not have permission to edit this plot")

    updated = dict(existing)
    for key in ("farmer_name", "land_name", "village", "district", "state", "pin_code", "crop_type", "growth_stage", "access_type"):
        if key in body and body[key] is not None and str(body[key]).strip() != "":
            updated[key] = str(body[key]).strip()

    if "dialect" in body and body["dialect"]:
        updated["dialect"] = str(body["dialect"]).strip().lower()

    if "area_value" in body or "area_unit" in body:
        area_val = float(body.get("area_value", updated.get("area_value", 1.0)))
        area_unit = str(body.get("area_unit", updated.get("area_unit", "bigha"))).strip().lower()
        updated["area_value"] = area_val
        updated["area_unit"] = area_unit
        updated["area_acres"] = round(area_val * 0.625, 2) if area_unit == "bigha" else round(area_val, 2)

    if "latitude" in body and body["latitude"] not in (None, ""):
        updated["latitude"] = float(body["latitude"])
    if "longitude" in body and body["longitude"] not in (None, ""):
        updated["longitude"] = float(body["longitude"])

    role = (user.get("role") or "FARMER").upper()
    raw_phone = body.get("phone_number") or body.get("phone")
    if raw_phone and role in ("ADMIN", "SARPANCH"):
        norm_phone = normalize_phone(raw_phone)
        updated["phone"] = norm_phone
        updated["phone_number"] = norm_phone

    district = updated.get("district", "Nalanda")
    village = updated.get("village", "Hilsa")
    updated["cluster_id"] = (
        str(body.get("cluster_id")).strip()
        if body.get("cluster_id")
        else f"{district.lower().replace(' ', '-')}-{village.lower().replace(' ', '-')}"
    )
    updated["updated_at"] = _now_ist().isoformat(timespec="seconds")

    cluster_delta = 0.0
    if MOCK_AWS:
        db = load_local_db()
        plots_list = db.setdefault("FasalKavach_Plots", [])
        idx = next((i for i, p in enumerate(plots_list) if p.get("plot_id") == plot_id), None)
        if idx is None:
            raise ValueError(f"Unknown plot_id: {plot_id}")
        plots_list[idx] = updated
        offsets = db.setdefault("FasalKavach_ClusterOffsets", [])
        existing_cluster = next((c for c in offsets if c["cluster_id"] == updated["cluster_id"]), None)
        if existing_cluster:
            cluster_delta = float(existing_cluster.get("delta_local", 0.0))
        else:
            offsets.append(
                {
                    "cluster_id": updated["cluster_id"],
                    "district": district,
                    "block": village,
                    "delta_local": 0.0,
                    "consecutive_false_positives": 0,
                    "total_reports": 0,
                    "frost_confirmed_count": 0,
                    "estimated_savings_inr": 0,
                    "updated_at": _now_ist().isoformat(timespec="seconds"),
                }
            )
        save_local_db(db)
    else:
        import boto3

        dynamodb = boto3.resource("dynamodb", region_name=AWS_REGION)
        dynamodb.Table("FasalKavach_Plots").put_item(Item=_to_ddb_decimals(updated))
        offsets_table = dynamodb.Table("FasalKavach_ClusterOffsets")
        existing_cluster = offsets_table.get_item(Key={"cluster_id": updated["cluster_id"]}).get("Item")
        if existing_cluster:
            cluster_delta = float(existing_cluster.get("delta_local", 0.0))
        else:
            offsets_table.put_item(
                Item=_to_ddb_decimals(
                    {
                        "cluster_id": updated["cluster_id"],
                        "district": district,
                        "block": village,
                        "delta_local": 0.0,
                        "consecutive_false_positives": 0,
                        "total_reports": 0,
                        "frost_confirmed_count": 0,
                        "estimated_savings_inr": 0,
                        "updated_at": _now_ist().isoformat(timespec="seconds"),
                    }
                )
            )

    baseline_eval = evaluate_plot_risk(updated, delta_local=cluster_delta)
    _persist_risk_log(baseline_eval, None)

    return {
        "plot": {**updated, "evaluation": baseline_eval},
        "evaluation": baseline_eval,
    }


def delete_plot_record(user: dict, plot_id: str) -> dict:
    """
    Deletes a plot from DynamoDB (or local_db.json) after verifying caller access via can_access_plot.
    """
    from auth import can_access_plot

    existing = get_plot_by_id(plot_id)
    if not existing:
        raise ValueError(f"Unknown plot_id: {plot_id}")
    if not can_access_plot(user, existing):
        raise PermissionError("You do not have permission to delete this plot")

    if MOCK_AWS:
        db = load_local_db()
        db["FasalKavach_Plots"] = [
            p for p in db.get("FasalKavach_Plots", []) if p.get("plot_id") != plot_id
        ]
        save_local_db(db)
    else:
        import boto3

        dynamodb = boto3.resource("dynamodb", region_name=AWS_REGION)
        dynamodb.Table("FasalKavach_Plots").delete_item(Key={"plot_id": plot_id})

    return {"deleted": True, "plot_id": plot_id}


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
    plots = _from_ddb_decimals(dynamodb.Table("FasalKavach_Plots").scan().get("Items", []))
    offsets_raw = _from_ddb_decimals(dynamodb.Table("FasalKavach_ClusterOffsets").scan().get("Items", []))
    offsets = {c["cluster_id"]: float(c.get("delta_local", 0.0)) for c in offsets_raw}
    return plots, offsets


def run_scheduled_4pm_batch(
    dispatch_sms: bool = True,
    weather_fetcher=None,
    send_safe: bool | None = None,
) -> dict:
    """
    Runs the 4:00 PM IST EventBridge evaluation across all registered plots:
      1. Batches Open-Meteo weather fetch ONCE per village cluster.
      2. Evaluates each plot in memory against its cluster weather payload.
      3. Sends individual SMS for single-plot farmers and consolidated SMS for shared phones.
      4. Sends daily SAFE status SMS when SEND_SAFE_DAILY_SMS is enabled (otherwise keeps SAFE silent).
    """
    include_safe = SEND_SAFE_DAILY_SMS if send_safe is None else bool(send_safe)
    plots, offsets = _load_plots_and_offsets()
    cluster_weather_map, weather_api_calls = fetch_cluster_weather_batch(
        plots, fetcher=weather_fetcher
    )

    phone_counts = Counter(
        (p.get("phone") or p.get("phone_number") or "+910000000000") for p in plots
    )

    evaluated_items = []
    alerts = []

    for plot in plots:
        cluster_key = _cluster_key_for_plot(plot)
        delta_local = offsets.get(plot.get("cluster_id", ""), 0.0)
        ev = evaluate_plot_risk(
            plot,
            delta_local=delta_local,
            cluster_weather=cluster_weather_map.get(cluster_key),
        )
        evaluated_items.append({"plot": plot, "evaluation": ev})

        phone = plot.get("phone") or plot.get("phone_number") or "+910000000000"
        is_shared_phone = phone_counts[phone] > 1
        should_notify_plot = ev["risk_level"] in ("CRITICAL_FROST", "BLIGHT_WATCH") or include_safe

        advisory_res = None
        if should_notify_plot:
            advisory_res = generate_and_dispatch_alert(
                plot,
                ev,
                dispatch_sms=bool(dispatch_sms and not is_shared_phone),
                silent_safe=not include_safe,
            )
            alerts.append(advisory_res)

        _persist_risk_log(ev, advisory_res)

    household_digests = group_alerts_by_phone(
        evaluated_items, dispatch_sms=dispatch_sms, send_safe=include_safe
    )
    return {
        "evaluated_count": len(evaluated_items),
        "clusters_batched": len(cluster_weather_map),
        "open_meteo_calls": weather_api_calls,
        "alerts_generated": len(alerts),
        "household_digests": household_digests,
        "evaluations": [item["evaluation"] for item in evaluated_items],
    }


def evaluate_and_dispatch_for_api(user: dict, body: dict) -> dict:
    """
    Shared handler for POST /api/evaluate (used by both local_server and AWS Lambda api_handler).
    Enforces caller access, evaluates plot risk, generates Bedrock/Polly/S3/SNS alert,
    computes household digest if multiple plots share the phone, and persists RiskLogs.
    """
    from auth import can_access_plot

    plots, offsets = _load_plots_and_offsets()
    plot_id = body.get("plot_id")
    plot = body.get("plot") or next((p for p in plots if p.get("plot_id") == plot_id), None)
    if not plot:
        if plots:
            plot = plots[0]
        else:
            raise ValueError("No plot supplied or registered")

    if not can_access_plot(user, plot):
        raise PermissionError("You do not have access to evaluate this plot")

    delta_local = float(body.get("delta_local", offsets.get(plot.get("cluster_id", ""), 0.0)))
    sim_override = body.get("simulator_override")
    dispatch_sms = bool(body.get("dispatch_sms", True))

    ev = evaluate_plot_risk(plot, delta_local=delta_local, simulator_override=sim_override)
    advisory = generate_and_dispatch_alert(
        plot,
        ev,
        dispatch_sms=dispatch_sms,
        silent_safe=bool(body.get("silent_safe", True)),
    )
    _persist_risk_log(ev, advisory)

    target_phone = plot.get("phone") or plot.get("phone_number")
    siblings = [
        p
        for p in plots
        if target_phone and (p.get("phone") or p.get("phone_number")) == target_phone
    ]
    household_digest = None
    if len(siblings) > 1:
        grouped_items = []
        for sib in siblings:
            sib_ev = (
                ev
                if sib.get("plot_id") == plot.get("plot_id")
                else evaluate_plot_risk(
                    sib,
                    delta_local=offsets.get(sib.get("cluster_id", ""), 0.0),
                    simulator_override=sim_override,
                )
            )
            grouped_items.append({"plot": sib, "evaluation": sib_ev})
        digests = group_alerts_by_phone(grouped_items, dispatch_sms=dispatch_sms)
        household_digest = digests[0] if digests else None

    return {
        "evaluation": ev,
        "advisory_dispatch": advisory,
        "household_digest": household_digest,
    }


def lambda_handler(event, context=None):
    """
    Supports:
      - EventBridge scheduled trigger (no simulator_override -> runs cluster-batched 4 PM batch)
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

    print("\n1) Cluster-Level Weather Batching Verification:")
    call_counter = {"count": 0}

    def _counting_offline_fetch(lat, lon):
        call_counter["count"] += 1
        return {
            "weather_source": "test_batch",
            "hourly": {
                "time": [f"2026-12-18T{h:02d}:00" for h in range(6)],
                "temperature_2m": [5.5, 4.9, 4.3, 3.2, 3.6, 5.0],
                "relative_humidity_2m": [86, 88, 90, 91, 90, 86],
                "dew_point_2m": [3.3, 3.0, 2.7, 1.8, 2.1, 2.8],
                "wind_speed_10m": [2.2, 2.1, 2.0, 2.0, 2.4, 3.2],
                "cloud_cover": [10, 10, 12, 10, 15, 20],
                "precipitation": [0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
            },
        }

    batch_summary = run_scheduled_4pm_batch(
        dispatch_sms=False, weather_fetcher=_counting_offline_fetch
    )
    assert batch_summary["open_meteo_calls"] < batch_summary["evaluated_count"], (
        "Expected fewer Open-Meteo calls than total plots via cluster batching"
    )
    print(
        f"   Evaluated {batch_summary['evaluated_count']} plots across "
        f"{batch_summary['clusters_batched']} clusters using only {batch_summary['open_meteo_calls']} weather fetches."
    )

    print("\n2) Crop-Stage Sensitivity & time_to_impact_hour Verification:")
    ev_potato_tuber = evaluate_plot_risk(
        sample_plot,
        delta_local=0.0,
        cluster_weather=_counting_offline_fetch(25.3, 85.2),
    )
    assert ev_potato_tuber["crop_stage_offset"] == 0.8
    assert ev_potato_tuber["frost_threshold_c"] == 4.8
    assert ev_potato_tuber["time_to_impact_hour"] == "~2:00 AM", (
        f"Expected ~2:00 AM for 4.3C <= 4.8C threshold, got {ev_potato_tuber['time_to_impact_hour']}"
    )
    print(
        f"   Potato (Tuber/Pod): Threshold={ev_potato_tuber['frost_threshold_c']}C "
        f"(+{ev_potato_tuber['crop_stage_offset']}C) | Impact={ev_potato_tuber['time_to_impact_hour']}"
    )

    print("\n3) Soil-Moisture / Rain Guardrail (>2mm precipitation) Verification:")
    ev_rain = evaluate_plot_risk(
        sample_plot,
        delta_local=sample_delta,
        simulator_override={
            "temp_c": 3.0,
            "rh_pct": 88,
            "wind_kmh": 2.0,
            "cloud_cover_pct": 10,
            "precipitation_mm": 5.4,
        },
    )
    assert ev_rain["rain_guardrail_triggered"] is True
    assert "drainage" in ev_rain["safe_window"]["action_window"].lower()
    assert "irrigate 4:30" not in ev_rain["safe_window"]["action_window"].lower()
    print(f"   Rain={ev_rain['precipitation_mm']}mm -> {ev_rain['safe_window']['action_window']}")

    print("\n4) Silent SAFE Plot Verification:")
    ev_safe = evaluate_plot_risk(
        plots[2],
        delta_local=0.0,
        simulator_override={"temp_c": 9.0, "rh_pct": 70, "wind_kmh": 7.0},
    )
    assert ev_safe["risk_level"] == "SAFE"
    adv_safe = generate_and_dispatch_alert(plots[2], ev_safe, dispatch_sms=True)
    assert adv_safe.get("silent") is True and adv_safe["sns"]["status"] == "skipped_safe"
    print(f"   SAFE plot kept silent: {adv_safe['sns']['status']}")

    print("\nAll FasalKavach backend evaluation checks passed!")
