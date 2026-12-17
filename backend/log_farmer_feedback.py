"""
FasalKavach Morning Ground-Truth Calibration Handler (AWS Lambda).
Logs farmer verification ("FROST_SEEN" vs "CROP_SAFE"), updates cluster delta_local
to combat false-positive alert fatigue, and increments Estimated Crop Loss Prevented (INR).
"""

from datetime import datetime, timedelta, timezone
from decimal import Decimal
import json
import os
import uuid

from seed_data import load_local_db, save_local_db

IST = timezone(timedelta(hours=5, minutes=30))
MOCK_AWS = os.getenv("MOCK_AWS", "true").lower() == "true"
AWS_REGION = os.getenv("AWS_REGION", "ap-south-1")

CROP_VALUE_PER_ACRE_INR = {
    "Potato": 65000,
    "Tomato": 85000,
    "Peas": 45000,
    "Mustard": 28000,
}


def _now_ist() -> str:
    return datetime.now(IST).isoformat(timespec="seconds")


def _clamp_delta(val: float) -> float:
    return round(max(-2.0, min(2.0, val)), 2)


def compute_crop_savings_inr(plot: dict, previous_alert: str, outcome: str, irrigation_done: bool) -> int:
    """
    Calculates Estimated Crop Value Saved (INR) when a CRITICAL_FROST alert is
    followed by evening irrigation and confirmed safe (or saved from severe loss).
    """
    if previous_alert != "CRITICAL_FROST" or not irrigation_done:
        return 0

    area_acres = float(plot.get("area_acres") or 0.0)
    if area_acres <= 0:
        val = float(plot.get("area_value") or 1.0)
        unit = (plot.get("area_unit") or "acres").lower()
        area_acres = val * 0.625 if unit == "bigha" else val

    crop_rate = CROP_VALUE_PER_ACRE_INR.get(plot.get("crop_type", "Potato"), 50000)
    # Protective irrigation prevents ~100% severe frost loss on protected plot
    return int(round(area_acres * crop_rate))


def record_ground_truth(
    plot_id: str,
    outcome: str,
    irrigation_done: bool = False,
    previous_alert: str = "CRITICAL_FROST",
) -> dict:
    outcome = outcome.upper()
    if outcome not in ("FROST_SEEN", "CROP_SAFE"):
        raise ValueError("outcome must be 'FROST_SEEN' or 'CROP_SAFE'")

    if MOCK_AWS:
        db = load_local_db()
        plots = db.get("FasalKavach_Plots", [])
        plot = next((p for p in plots if p["plot_id"] == plot_id), None)
        if not plot:
            raise ValueError(f"Unknown plot_id: {plot_id}")

        cluster_id = plot["cluster_id"]
        offsets = db.setdefault("FasalKavach_ClusterOffsets", [])
        cluster = next((c for c in offsets if c["cluster_id"] == cluster_id), None)
        if not cluster:
            cluster = {
                "cluster_id": cluster_id,
                "district": plot.get("district", ""),
                "block": plot.get("village", ""),
                "delta_local": 0.0,
                "consecutive_false_positives": 0,
                "total_reports": 0,
                "frost_confirmed_count": 0,
                "estimated_savings_inr": 0,
                "updated_at": _now_ist(),
            }
            offsets.append(cluster)

        delta_before = float(cluster.get("delta_local", 0.0))
        fp_streak = int(cluster.get("consecutive_false_positives", 0))
        fatigue_adjusted = False

        if outcome == "FROST_SEEN":
            fp_streak = 0
            cluster["frost_confirmed_count"] = int(cluster.get("frost_confirmed_count", 0)) + 1
            delta_after = _clamp_delta(delta_before - 0.25)
        else:  # CROP_SAFE
            if previous_alert == "CRITICAL_FROST" and not irrigation_done:
                fp_streak += 1
                if fp_streak >= 2:
                    # Tighten trigger threshold after repeated false-positive warnings
                    delta_after = _clamp_delta(delta_before + 0.35)
                    fatigue_adjusted = True
                else:
                    delta_after = _clamp_delta(delta_before + 0.15)
            else:
                fp_streak = 0
                delta_after = delta_before

        savings_added = compute_crop_savings_inr(plot, previous_alert, outcome, irrigation_done)
        cluster["delta_local"] = delta_after
        cluster["consecutive_false_positives"] = fp_streak
        cluster["total_reports"] = int(cluster.get("total_reports", 0)) + 1
        cluster["estimated_savings_inr"] = int(cluster.get("estimated_savings_inr", 0)) + savings_added
        cluster["updated_at"] = _now_ist()

        feedback_entry = {
            "feedback_id": f"fb-{uuid.uuid4().hex[:6]}",
            "plot_id": plot_id,
            "farmer_name": plot.get("farmer_name"),
            "village": f"{plot.get('village')}, {plot.get('district')}",
            "cluster_id": cluster_id,
            "outcome": outcome,
            "irrigation_done": irrigation_done,
            "previous_alert": previous_alert,
            "delta_local_before": delta_before,
            "delta_local_after": delta_after,
            "fatigue_adjusted": fatigue_adjusted,
            "savings_added_inr": savings_added,
            "reported_at": _now_ist(),
        }
        db.setdefault("FasalKavach_Feedback", []).insert(0, feedback_entry)
        save_local_db(db)

        total_savings = sum(int(c.get("estimated_savings_inr", 0)) for c in offsets)
        return {
            "feedback": feedback_entry,
            "cluster_offset": cluster,
            "total_estimated_savings_inr": total_savings,
        }

    # Real AWS DynamoDB mode (ap-south-1)
    import boto3

    dynamodb = boto3.resource("dynamodb", region_name=AWS_REGION)
    plots_table = dynamodb.Table("FasalKavach_Plots")
    offsets_table = dynamodb.Table("FasalKavach_ClusterOffsets")

    plot = plots_table.get_item(Key={"plot_id": plot_id}).get("Item")
    if not plot:
        raise ValueError(f"Unknown plot_id: {plot_id}")

    cluster_id = plot["cluster_id"]
    cluster = offsets_table.get_item(Key={"cluster_id": cluster_id}).get("Item") or {
        "cluster_id": cluster_id,
        "district": plot.get("district", ""),
        "block": plot.get("village", ""),
        "delta_local": Decimal("0.0"),
        "consecutive_false_positives": 0,
        "total_reports": 0,
        "frost_confirmed_count": 0,
        "estimated_savings_inr": 0,
    }

    delta_before = float(cluster.get("delta_local", 0.0))
    fp_streak = int(cluster.get("consecutive_false_positives", 0))
    frost_count = int(cluster.get("frost_confirmed_count", 0))
    fatigue_adjusted = False

    if outcome == "FROST_SEEN":
        fp_streak = 0
        frost_count += 1
        delta_after = _clamp_delta(delta_before - 0.25)
    else:
        if previous_alert == "CRITICAL_FROST" and not irrigation_done:
            fp_streak += 1
            if fp_streak >= 2:
                delta_after = _clamp_delta(delta_before + 0.35)
                fatigue_adjusted = True
            else:
                delta_after = _clamp_delta(delta_before + 0.15)
        else:
            fp_streak = 0
            delta_after = delta_before

    savings_added = compute_crop_savings_inr(plot, previous_alert, outcome, irrigation_done)
    new_savings = int(cluster.get("estimated_savings_inr", 0)) + savings_added
    total_reports = int(cluster.get("total_reports", 0)) + 1

    offsets_table.put_item(
        Item={
            "cluster_id": cluster_id,
            "district": cluster.get("district", plot.get("district", "")),
            "block": cluster.get("block", plot.get("village", "")),
            "delta_local": Decimal(str(delta_after)),
            "consecutive_false_positives": fp_streak,
            "total_reports": total_reports,
            "frost_confirmed_count": frost_count,
            "estimated_savings_inr": new_savings,
            "updated_at": _now_ist(),
        }
    )

    return {
        "feedback": {
            "feedback_id": f"fb-{uuid.uuid4().hex[:6]}",
            "plot_id": plot_id,
            "farmer_name": plot.get("farmer_name"),
            "village": f"{plot.get('village')}, {plot.get('district')}",
            "cluster_id": cluster_id,
            "outcome": outcome,
            "irrigation_done": irrigation_done,
            "previous_alert": previous_alert,
            "delta_local_before": delta_before,
            "delta_local_after": delta_after,
            "fatigue_adjusted": fatigue_adjusted,
            "savings_added_inr": savings_added,
            "reported_at": _now_ist(),
        },
        "cluster_offset": {
            "cluster_id": cluster_id,
            "delta_local": delta_after,
            "consecutive_false_positives": fp_streak,
            "total_reports": total_reports,
            "frost_confirmed_count": frost_count,
            "estimated_savings_inr": new_savings,
        },
    }


def lambda_handler(event, context=None):
    body = event.get("body", event) if isinstance(event, dict) else {}
    if isinstance(body, str):
        body = json.loads(body)

    result = record_ground_truth(
        plot_id=body["plot_id"],
        outcome=body["outcome"],
        irrigation_done=bool(body.get("irrigation_done", False)),
        previous_alert=body.get("previous_alert", "CRITICAL_FROST"),
    )
    return {
        "statusCode": 200,
        "headers": {
            "Content-Type": "application/json",
            "Access-Control-Allow-Origin": "*",
        },
        "body": json.dumps(result, ensure_ascii=False),
    }
