"""
Seed script for FasalKavach DynamoDB tables (or local JSON store when MOCK_AWS=true).
Pre-populates 9 Bihar smallholder plots across Nalanda, Samastipur, and Vaishali,
along with cluster calibration offsets and baseline risk logs.
"""

from decimal import Decimal
import json
import os
from pathlib import Path

MOCK_AWS = os.getenv("MOCK_AWS", "true").lower() == "true"
AWS_REGION = os.getenv("AWS_REGION", "ap-south-1")
LOCAL_DB_PATH = Path(__file__).parent / "local_db.json"

SEED_PLOTS = [
    {
        "plot_id": "plot-nalanda-01",
        "farmer_name": "Ramesh Kumar",
        "phone_number": "+919835011201",
        "village": "Hilsa",
        "district": "Nalanda",
        "state": "Bihar",
        "pin_code": "801302",
        "cluster_id": "nalanda-hilsa",
        "latitude": 25.3182,
        "longitude": 85.2804,
        "crop_type": "Potato",
        "growth_stage": "Tuber/Pod",
        "area_value": 1.5,
        "area_unit": "bigha",
        "area_acres": 0.94,
        "dialect": "hindi",
        "city_forecast_temp": 7.5,
        "created_at": "2026-12-10T10:00:00+05:30",
    },
    {
        "plot_id": "plot-nalanda-02",
        "farmer_name": "Sunita Devi",
        "phone_number": "+919835011201",  # Shared household phone with Ramesh Kumar
        "village": "Hilsa",
        "district": "Nalanda",
        "state": "Bihar",
        "pin_code": "801302",
        "cluster_id": "nalanda-hilsa",
        "latitude": 25.3245,
        "longitude": 85.2890,
        "crop_type": "Mustard",
        "growth_stage": "Flowering",
        "area_value": 1.0,
        "area_unit": "bigha",
        "area_acres": 0.63,
        "dialect": "hindi",
        "city_forecast_temp": 7.5,
        "created_at": "2026-12-10T10:15:00+05:30",
    },
    {
        "plot_id": "plot-nalanda-03",
        "farmer_name": "Mahesh Prasad",
        "phone_number": "+919431209811",
        "village": "Rajgir",
        "district": "Nalanda",
        "state": "Bihar",
        "pin_code": "803116",
        "cluster_id": "nalanda-rajgir",
        "latitude": 25.0285,
        "longitude": 85.4201,
        "crop_type": "Tomato",
        "growth_stage": "Flowering",
        "area_value": 0.8,
        "area_unit": "acres",
        "area_acres": 0.80,
        "dialect": "hindi",
        "city_forecast_temp": 8.0,
        "created_at": "2026-12-11T09:30:00+05:30",
    },
    {
        "plot_id": "plot-samastipur-01",
        "farmer_name": "Birendra Jha",
        "phone_number": "+919934502210",
        "village": "Pusa",
        "district": "Samastipur",
        "state": "Bihar",
        "pin_code": "848125",
        "cluster_id": "samastipur-pusa",
        "latitude": 25.9830,
        "longitude": 85.6745,
        "crop_type": "Potato",
        "growth_stage": "Vegetative",
        "area_value": 2.0,
        "area_unit": "bigha",
        "area_acres": 1.25,
        "dialect": "maithili",
        "city_forecast_temp": 9.2,
        "created_at": "2026-12-11T11:00:00+05:30",
    },
    {
        "plot_id": "plot-samastipur-02",
        "farmer_name": "Anita Kumari",
        "phone_number": "+919934502210",  # Shared village/household phone with Birendra Jha
        "village": "Pusa",
        "district": "Samastipur",
        "state": "Bihar",
        "pin_code": "848125",
        "cluster_id": "samastipur-pusa",
        "latitude": 25.9781,
        "longitude": 85.6682,
        "crop_type": "Tomato",
        "growth_stage": "Tuber/Pod",
        "area_value": 1.2,
        "area_unit": "bigha",
        "area_acres": 0.75,
        "dialect": "maithili",
        "city_forecast_temp": 9.2,
        "created_at": "2026-12-12T08:45:00+05:30",
    },
    {
        "plot_id": "plot-samastipur-03",
        "farmer_name": "Suresh Yadav",
        "phone_number": "+919709114422",
        "village": "Dalsinghsarai",
        "district": "Samastipur",
        "state": "Bihar",
        "pin_code": "848114",
        "cluster_id": "samastipur-dalsinghsarai",
        "latitude": 25.6725,
        "longitude": 85.8342,
        "crop_type": "Peas",
        "growth_stage": "Flowering",
        "area_value": 1.5,
        "area_unit": "acres",
        "area_acres": 1.50,
        "dialect": "maithili",
        "city_forecast_temp": 10.5,
        "created_at": "2026-12-12T12:10:00+05:30",
    },
    {
        "plot_id": "plot-vaishali-01",
        "farmer_name": "Vinod Singh",
        "phone_number": "+919523408819",
        "village": "Hajipur",
        "district": "Vaishali",
        "state": "Bihar",
        "pin_code": "844101",
        "cluster_id": "vaishali-hajipur",
        "latitude": 25.6892,
        "longitude": 85.2094,
        "crop_type": "Potato",
        "growth_stage": "Tuber/Pod",
        "area_value": 2.5,
        "area_unit": "bigha",
        "area_acres": 1.56,
        "dialect": "bhojpuri",
        "city_forecast_temp": 8.4,
        "created_at": "2026-12-13T14:20:00+05:30",
    },
    {
        "plot_id": "plot-vaishali-02",
        "farmer_name": "Geeta Devi",
        "phone_number": "+919162007733",
        "village": "Mahnar",
        "district": "Vaishali",
        "state": "Bihar",
        "pin_code": "844506",
        "cluster_id": "vaishali-mahnar",
        "latitude": 25.6095,
        "longitude": 85.5021,
        "crop_type": "Tomato",
        "growth_stage": "Vegetative",
        "area_value": 1.0,
        "area_unit": "acres",
        "area_acres": 1.00,
        "dialect": "bhojpuri",
        "city_forecast_temp": 9.0,
        "created_at": "2026-12-14T09:10:00+05:30",
    },
    {
        "plot_id": "plot-vaishali-03",
        "farmer_name": "Kamlesh Paswan",
        "phone_number": "+919801445590",
        "village": "Lalganj",
        "district": "Vaishali",
        "state": "Bihar",
        "pin_code": "844121",
        "cluster_id": "vaishali-lalganj",
        "latitude": 25.8691,
        "longitude": 85.1742,
        "crop_type": "Mustard",
        "growth_stage": "Seedling",
        "area_value": 1.8,
        "area_unit": "bigha",
        "area_acres": 1.13,
        "dialect": "bhojpuri",
        "city_forecast_temp": 11.2,
        "created_at": "2026-12-14T15:00:00+05:30",
    },
]

SEED_CLUSTER_OFFSETS = [
    {
        "cluster_id": "nalanda-hilsa",
        "district": "Nalanda",
        "block": "Hilsa",
        "delta_local": -0.25,
        "consecutive_false_positives": 0,
        "total_reports": 6,
        "frost_confirmed_count": 4,
        "estimated_savings_inr": 148500,
        "updated_at": "2026-12-17T07:30:00+05:30",
    },
    {
        "cluster_id": "nalanda-rajgir",
        "district": "Nalanda",
        "block": "Rajgir",
        "delta_local": 0.0,
        "consecutive_false_positives": 0,
        "total_reports": 3,
        "frost_confirmed_count": 2,
        "estimated_savings_inr": 68000,
        "updated_at": "2026-12-17T07:15:00+05:30",
    },
    {
        "cluster_id": "samastipur-pusa",
        "district": "Samastipur",
        "block": "Pusa",
        "delta_local": 0.15,
        "consecutive_false_positives": 1,
        "total_reports": 5,
        "frost_confirmed_count": 2,
        "estimated_savings_inr": 81250,
        "updated_at": "2026-12-17T07:05:00+05:30",
    },
    {
        "cluster_id": "samastipur-dalsinghsarai",
        "district": "Samastipur",
        "block": "Dalsinghsarai",
        "delta_local": 0.0,
        "consecutive_false_positives": 0,
        "total_reports": 2,
        "frost_confirmed_count": 0,
        "estimated_savings_inr": 0,
        "updated_at": "2026-12-16T08:00:00+05:30",
    },
    {
        "cluster_id": "vaishali-hajipur",
        "district": "Vaishali",
        "block": "Hajipur",
        "delta_local": -0.20,
        "consecutive_false_positives": 0,
        "total_reports": 4,
        "frost_confirmed_count": 3,
        "estimated_savings_inr": 101400,
        "updated_at": "2026-12-17T06:55:00+05:30",
    },
    {
        "cluster_id": "vaishali-mahnar",
        "district": "Vaishali",
        "block": "Mahnar",
        "delta_local": 0.0,
        "consecutive_false_positives": 0,
        "total_reports": 1,
        "frost_confirmed_count": 0,
        "estimated_savings_inr": 0,
        "updated_at": "2026-12-16T07:45:00+05:30",
    },
    {
        "cluster_id": "vaishali-lalganj",
        "district": "Vaishali",
        "block": "Lalganj",
        "delta_local": 0.0,
        "consecutive_false_positives": 0,
        "total_reports": 2,
        "frost_confirmed_count": 0,
        "estimated_savings_inr": 0,
        "updated_at": "2026-12-15T07:30:00+05:30",
    },
]

SEED_USERS = [
    {
        "user_id": "user-admin-01",
        "name": "System Admin (FPO Lead)",
        "phone_number": "+919800000001",
        "role": "ADMIN",
        "assigned_cluster_ids": [],
        "panchayat_name": "All Bihar & UP",
        "district": "Patna",
        "state": "Bihar",
        "status": "ACTIVE",
        "created_at": "2026-12-09T08:00:00+05:30",
    },
    {
        "user_id": "user-sarpanch-hilsa",
        "name": "Ramprasad Verma (Sarpanch)",
        "phone_number": "+919835099001",
        "role": "SARPANCH",
        "assigned_cluster_ids": ["nalanda-hilsa", "nalanda-rajgir"],
        "panchayat_name": "Hilsa",
        "district": "Nalanda",
        "state": "Bihar",
        "status": "ACTIVE",
        "created_at": "2026-12-09T09:00:00+05:30",
    },
    {
        "user_id": "user-sarpanch-pusa",
        "name": "Devendra Thakur (Sarpanch)",
        "phone_number": "+919934599002",
        "role": "SARPANCH",
        "assigned_cluster_ids": ["samastipur-pusa", "samastipur-dalsinghsarai"],
        "panchayat_name": "Pusa",
        "district": "Samastipur",
        "state": "Bihar",
        "status": "ACTIVE",
        "created_at": "2026-12-09T09:15:00+05:30",
    },
    {
        "user_id": "user-farmer-01",
        "name": "Ramesh Kumar",
        "phone_number": "+919835011201",
        "role": "FARMER",
        "assigned_cluster_ids": ["nalanda-hilsa"],
        "panchayat_name": "Hilsa",
        "district": "Nalanda",
        "state": "Bihar",
        "status": "ACTIVE",
        "created_at": "2026-12-10T10:00:00+05:30",
    },
    {
        "user_id": "user-farmer-02",
        "name": "Birendra Jha",
        "phone_number": "+919934502210",
        "role": "FARMER",
        "assigned_cluster_ids": ["samastipur-pusa"],
        "panchayat_name": "Pusa",
        "district": "Samastipur",
        "state": "Bihar",
        "status": "ACTIVE",
        "created_at": "2026-12-11T11:00:00+05:30",
    },
    {
        "user_id": "user-farmer-03",
        "name": "Vinod Singh",
        "phone_number": "+919523408819",
        "role": "FARMER",
        "assigned_cluster_ids": ["vaishali-hajipur"],
        "panchayat_name": "Hajipur",
        "district": "Vaishali",
        "state": "Bihar",
        "status": "ACTIVE",
        "created_at": "2026-12-13T14:20:00+05:30",
    },
]

SEED_FEEDBACK_HISTORY = [
    {
        "feedback_id": "fb-001",
        "plot_id": "plot-nalanda-01",
        "farmer_name": "Ramesh Kumar",
        "village": "Hilsa, Nalanda",
        "cluster_id": "nalanda-hilsa",
        "outcome": "FROST_SEEN",
        "irrigation_done": True,
        "previous_alert": "CRITICAL_FROST",
        "delta_local_before": 0.0,
        "delta_local_after": -0.25,
        "savings_added_inr": 61100,
        "reported_at": "2026-12-17T07:10:00+05:30",
    },
    {
        "feedback_id": "fb-002",
        "plot_id": "plot-samastipur-01",
        "farmer_name": "Birendra Jha",
        "village": "Pusa, Samastipur",
        "cluster_id": "samastipur-pusa",
        "outcome": "CROP_SAFE",
        "irrigation_done": False,
        "previous_alert": "CRITICAL_FROST",
        "delta_local_before": 0.0,
        "delta_local_after": 0.15,
        "savings_added_inr": 0,
        "reported_at": "2026-12-17T07:05:00+05:30",
    },
]


def _to_ddb_decimals(obj):
    if isinstance(obj, float):
        return Decimal(str(obj))
    if isinstance(obj, dict):
        return {k: _to_ddb_decimals(v) for k, v in obj.items()}
    if isinstance(obj, list):
        return [_to_ddb_decimals(v) for v in obj]
    return obj


def _with_phone_alias(plots: list) -> list:
    return [{**p, "phone": p.get("phone") or p.get("phone_number", "")} for p in plots]


def _enrich_seed_plots() -> list:
    enriched = []
    for idx, p in enumerate(_with_phone_alias(SEED_PLOTS)):
        item = dict(p)
        if "registered_by_user_id" not in item:
            # Show realistic mix of self-registered and Sarpanch proxy-registered plots
            if idx in (1, 4, 7):
                item["registered_by_user_id"] = "user-sarpanch-hilsa"
                item["registered_by_role"] = "SARPANCH"
                item["registration_mode"] = "PROXY"
            else:
                item["registered_by_user_id"] = "user-farmer-01"
                item["registered_by_role"] = "FARMER"
                item["registration_mode"] = "SELF"
        enriched.append(item)
    return enriched


def load_local_db() -> dict:
    if LOCAL_DB_PATH.exists():
        with open(LOCAL_DB_PATH, "r", encoding="utf-8") as f:
            db = json.load(f)
        changed = False
        if "FasalKavach_Users" not in db:
            db["FasalKavach_Users"] = SEED_USERS
            changed = True
        aliased_plots = _with_phone_alias(db.get("FasalKavach_Plots", []))
        if aliased_plots != db.get("FasalKavach_Plots", []):
            db["FasalKavach_Plots"] = aliased_plots
            changed = True
        if changed:
            save_local_db(db)
        return db
    return seed_local_db()


def save_local_db(db: dict) -> None:
    with open(LOCAL_DB_PATH, "w", encoding="utf-8") as f:
        json.dump(db, f, indent=2, ensure_ascii=False)


def seed_local_db() -> dict:
    db = {
        "FasalKavach_Users": SEED_USERS,
        "FasalKavach_Plots": _enrich_seed_plots(),
        "FasalKavach_ClusterOffsets": SEED_CLUSTER_OFFSETS,
        "FasalKavach_RiskLogs": [],
        "FasalKavach_Feedback": SEED_FEEDBACK_HISTORY,
    }
    save_local_db(db)
    return db


def seed_aws_dynamodb() -> None:
    import boto3

    dynamodb = boto3.resource("dynamodb", region_name=AWS_REGION)
    users_table = dynamodb.Table("FasalKavach_Users")
    plots_table = dynamodb.Table("FasalKavach_Plots")
    offsets_table = dynamodb.Table("FasalKavach_ClusterOffsets")

    for user in SEED_USERS:
        users_table.put_item(Item=_to_ddb_decimals(user))

    for plot in _enrich_seed_plots():
        plots_table.put_item(Item=_to_ddb_decimals(plot))

    for offset in SEED_CLUSTER_OFFSETS:
        offsets_table.put_item(Item=_to_ddb_decimals(offset))

    print(
        f"[AWS:{AWS_REGION}] Seeded {len(SEED_USERS)} users, {len(SEED_PLOTS)} plots, "
        f"and {len(SEED_CLUSTER_OFFSETS)} clusters into DynamoDB."
    )


if __name__ == "__main__":
    if MOCK_AWS:
        db = seed_local_db()
        print(
            f"[MOCK_AWS=true] Seeded {len(db['FasalKavach_Users'])} users, "
            f"{len(db['FasalKavach_Plots'])} plots, and "
            f"{len(db['FasalKavach_ClusterOffsets'])} cluster offsets to {LOCAL_DB_PATH}"
        )
    else:
        seed_aws_dynamodb()
