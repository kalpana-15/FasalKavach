"""
FasalKavach Morning Ground-Truth Calibration Handler (AWS Lambda).
Logs farmer verification ("FROST_SEEN" vs "CROP_SAFE") with:
  1. Cluster Consensus Rule: Single accidental "Crop Safe" taps never shift delta_local.
     Only tightens delta_local by -0.25C when >= 60% of >= 2 verified morning reports
     in the cluster report "CROP_SAFE" after a CRITICAL_FROST alert.
  2. Asymmetric Safety Rule: ANY "FROST_SEEN" report in the cluster immediately resets /
     loosens delta_local upward so the system never misses a cold wave.
  3. Strict Cap: delta_local is always capped between -1.0C and +1.0C.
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

DELTA_MIN_C = -1.0
DELTA_MAX_C = 1.0
CONSENSUS_MIN_REPORTS = 2
CONSENSUS_SAFE_RATIO = 0.60
CONSENSUS_TIGHTEN_STEP = -0.25
FROST_LOOSEN_STEP = 0.25

CROP_VALUE_PER_ACRE_INR = {
    "Potato": 65000,
    "Tomato": 85000,
    "Peas": 45000,
    "Mustard": 28000,
}


def _now_ist() -> str:
    return datetime.now(IST).isoformat(timespec="seconds")


def clamp_delta(val: float) -> float:
    """Strictly caps delta_local between -1.0C and +1.0C."""
    return round(max(DELTA_MIN_C, min(DELTA_MAX_C, float(val))), 2)


def compute_crop_savings_inr(plot: dict, previous_alert: str, outcome: str, irrigation_done: bool) -> int:
    """
    Calculates Estimated Crop Value Saved (INR) when a CRITICAL_FROST alert is
    followed by protective evening irrigation.
    """
    if previous_alert != "CRITICAL_FROST" or not irrigation_done:
        return 0

    area_acres = float(plot.get("area_acres") or 0.0)
    if area_acres <= 0:
        val = float(plot.get("area_value") or 1.0)
        unit = (plot.get("area_unit") or "acres").lower()
        area_acres = val * 0.625 if unit == "bigha" else val

    crop_rate = CROP_VALUE_PER_ACRE_INR.get(plot.get("crop_type", "Potato"), 50000)
    return int(round(area_acres * crop_rate))


def apply_consensus_calibration(
    cluster: dict,
    outcome: str,
    irrigation_done: bool,
    previous_alert: str,
) -> dict:
    """
    Shared pure calibration logic used by both MOCK_AWS and DynamoDB modes.
    Returns updated calibration metrics for the cluster.
    """
    delta_before = clamp_delta(float(cluster.get("delta_local", 0.0)))
    safe_window = int(cluster.get("morning_safe_reports", 0))
    frost_window = int(cluster.get("morning_frost_reports", 0))
    frost_confirmed = int(cluster.get("frost_confirmed_count", 0))
    fatigue_adjusted = False
    consensus_met = False

    if outcome == "FROST_SEEN":
        # Asymmetric safety rule: immediately reset negative tightening or loosen upward
        frost_confirmed += 1
        safe_window = 0
        frost_window = 0
        if delta_before < 0.0:
            delta_after = 0.0
        else:
            delta_after = clamp_delta(delta_before + FROST_LOOSEN_STEP)
    else:  # CROP_SAFE
        if previous_alert == "CRITICAL_FROST" and not irrigation_done:
            safe_window += 1
            total_window = safe_window + frost_window
            safe_ratio = safe_window / total_window if total_window > 0 else 0.0
            if total_window >= CONSENSUS_MIN_REPORTS and safe_ratio >= CONSENSUS_SAFE_RATIO:
                delta_after = clamp_delta(delta_before + CONSENSUS_TIGHTEN_STEP)
                fatigue_adjusted = True
                consensus_met = True
                safe_window = 0
                frost_window = 0
            else:
                # Single accidental tap or <60% consensus leaves delta_local unchanged
                delta_after = delta_before
        else:
            delta_after = delta_before

    return {
        "delta_before": delta_before,
        "delta_after": delta_after,
        "morning_safe_reports": safe_window,
        "morning_frost_reports": frost_window,
        "frost_confirmed_count": frost_confirmed,
        "fatigue_adjusted": fatigue_adjusted,
        "consensus_met": consensus_met,
    }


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
                "morning_safe_reports": 0,
                "morning_frost_reports": 0,
                "total_reports": 0,
                "frost_confirmed_count": 0,
                "estimated_savings_inr": 0,
                "updated_at": _now_ist(),
            }
            offsets.append(cluster)

        cal = apply_consensus_calibration(cluster, outcome, irrigation_done, previous_alert)
        savings_added = compute_crop_savings_inr(plot, previous_alert, outcome, irrigation_done)

        cluster["delta_local"] = cal["delta_after"]
        cluster["morning_safe_reports"] = cal["morning_safe_reports"]
        cluster["morning_frost_reports"] = cal["morning_frost_reports"]
        cluster["consecutive_false_positives"] = cal["morning_safe_reports"]
        cluster["frost_confirmed_count"] = cal["frost_confirmed_count"]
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
            "delta_local_before": cal["delta_before"],
            "delta_local_after": cal["delta_after"],
            "fatigue_adjusted": cal["fatigue_adjusted"],
            "consensus_met": cal["consensus_met"],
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
        "morning_safe_reports": 0,
        "morning_frost_reports": 0,
        "total_reports": 0,
        "frost_confirmed_count": 0,
        "estimated_savings_inr": 0,
    }

    cal = apply_consensus_calibration(cluster, outcome, irrigation_done, previous_alert)
    savings_added = compute_crop_savings_inr(plot, previous_alert, outcome, irrigation_done)
    new_savings = int(cluster.get("estimated_savings_inr", 0)) + savings_added
    total_reports = int(cluster.get("total_reports", 0)) + 1

    offsets_table.put_item(
        Item={
            "cluster_id": cluster_id,
            "district": cluster.get("district", plot.get("district", "")),
            "block": cluster.get("block", plot.get("village", "")),
            "delta_local": Decimal(str(cal["delta_after"])),
            "consecutive_false_positives": cal["morning_safe_reports"],
            "morning_safe_reports": cal["morning_safe_reports"],
            "morning_frost_reports": cal["morning_frost_reports"],
            "total_reports": total_reports,
            "frost_confirmed_count": cal["frost_confirmed_count"],
            "estimated_savings_inr": new_savings,
            "updated_at": _now_ist(),
        }
    )

    feedback_entry = {
        "feedback_id": f"fb-{uuid.uuid4().hex[:6]}",
        "plot_id": plot_id,
        "farmer_name": plot.get("farmer_name"),
        "village": f"{plot.get('village')}, {plot.get('district')}",
        "cluster_id": cluster_id,
        "outcome": outcome,
        "irrigation_done": irrigation_done,
        "previous_alert": previous_alert,
        "delta_local_before": Decimal(str(cal["delta_before"])),
        "delta_local_after": Decimal(str(cal["delta_after"])),
        "fatigue_adjusted": cal["fatigue_adjusted"],
        "consensus_met": cal["consensus_met"],
        "savings_added_inr": savings_added,
        "reported_at": _now_ist(),
    }
    feedback_table = dynamodb.Table("FasalKavach_Feedback")
    feedback_table.put_item(Item=feedback_entry)

    return {
        "feedback": {
            **feedback_entry,
            "delta_local_before": cal["delta_before"],
            "delta_local_after": cal["delta_after"],
        },
        "cluster_offset": {
            "cluster_id": cluster_id,
            "delta_local": cal["delta_after"],
            "consecutive_false_positives": cal["morning_safe_reports"],
            "morning_safe_reports": cal["morning_safe_reports"],
            "morning_frost_reports": cal["morning_frost_reports"],
            "total_reports": total_reports,
            "frost_confirmed_count": cal["frost_confirmed_count"],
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
