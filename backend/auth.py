"""
FasalKavach Authentication & 3-Role RBAC Module.
Supports:
  - Phone + OTP login (MOCK_AWS=true accepts OTP '123456'; MOCK_AWS=false sends via SNS)
  - HS256 JWT token signing & verification (compatible with Cognito claim shapes)
  - Role-based scoping for FARMER, SARPANCH (Panchayat/Cluster-scoped), and ADMIN
"""

import base64
from datetime import datetime, timedelta, timezone
import hashlib
import hmac
import json
import os
import re
import secrets
import time
import uuid

from seed_data import load_local_db, save_local_db

IST = timezone(timedelta(hours=5, minutes=30))
MOCK_AWS = os.getenv("MOCK_AWS", "true").lower() == "true"
AWS_REGION = os.getenv("AWS_REGION", "ap-south-1")
JWT_SECRET = os.getenv("FASALKAVACH_JWT_SECRET", "fasalkavach-dev-secret-change-in-prod")
JWT_TTL_SECONDS = int(os.getenv("JWT_TTL_SECONDS", "86400"))

VALID_ROLES = ("FARMER", "SARPANCH", "ADMIN")
_PENDING_OTPS = {}


def normalize_phone(phone: str) -> str:
    digits = re.sub(r"\D", "", str(phone or ""))
    if len(digits) == 10:
        return f"+91{digits}"
    if len(digits) == 12 and digits.startswith("91"):
        return f"+{digits}"
    if str(phone).startswith("+") and len(digits) >= 10:
        return f"+{digits}"
    raise ValueError(f"Invalid Indian mobile phone number: {phone}")


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(data: str) -> bytes:
    padding = "=" * (-len(data) % 4)
    return base64.urlsafe_b64decode(data + padding)


def create_jwt(user: dict, ttl_seconds: int = JWT_TTL_SECONDS) -> str:
    header = {"alg": "HS256", "typ": "JWT"}
    now = int(time.time())
    payload = {
        "sub": user["user_id"],
        "user_id": user["user_id"],
        "name": user.get("name", ""),
        "phone_number": user["phone_number"],
        "role": user["role"],
        "assigned_cluster_ids": user.get("assigned_cluster_ids", []),
        "panchayat_name": user.get("panchayat_name", ""),
        "iat": now,
        "exp": now + ttl_seconds,
    }
    h_b64 = _b64url_encode(json.dumps(header, separators=(",", ":")).encode("utf-8"))
    p_b64 = _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    signing_input = f"{h_b64}.{p_b64}".encode("ascii")
    sig = hmac.new(JWT_SECRET.encode("utf-8"), signing_input, hashlib.sha256).digest()
    return f"{h_b64}.{p_b64}.{_b64url_encode(sig)}"


def decode_jwt(token: str) -> dict:
    try:
        parts = token.strip().split(".")
        if len(parts) != 3:
            raise ValueError("Malformed JWT")
        h_b64, p_b64, s_b64 = parts
        signing_input = f"{h_b64}.{p_b64}".encode("ascii")
        expected_sig = hmac.new(
            JWT_SECRET.encode("utf-8"), signing_input, hashlib.sha256
        ).digest()
        if not hmac.compare_digest(_b64url_decode(s_b64), expected_sig):
            raise ValueError("Invalid JWT signature")
        payload = json.loads(_b64url_decode(p_b64).decode("utf-8"))
        if int(payload.get("exp", 0)) < int(time.time()):
            raise ValueError("JWT expired")
        return payload
    except Exception as exc:
        raise PermissionError(f"Unauthorized: {exc}") from exc


def extract_user_from_headers(headers) -> dict:
    """Extracts and verifies Bearer JWT from HTTP headers. Returns None if omitted."""
    auth_header = ""
    if hasattr(headers, "get"):
        auth_header = headers.get("Authorization") or headers.get("authorization") or ""
    if not auth_header.startswith("Bearer "):
        return None
    token = auth_header[7:].strip()
    if not token:
        return None
    return decode_jwt(token)


def request_otp(phone_number: str) -> dict:
    norm_phone = normalize_phone(phone_number)
    otp = "123456" if MOCK_AWS else f"{secrets.randbelow(900000) + 100000}"
    _PENDING_OTPS[norm_phone] = {
        "otp": otp,
        "expires_at": time.time() + 300,
    }

    if not MOCK_AWS:
        import boto3

        sns = boto3.client("sns", region_name=AWS_REGION)
        sns.publish(
            PhoneNumber=norm_phone,
            Message=f"FasalKavach login OTP: {otp}. Valid for 5 minutes.",
            MessageAttributes={
                "AWS.SNS.SMS.SMSType": {
                    "DataType": "String",
                    "StringValue": "Transactional",
                }
            },
        )

    resp = {"sent": True, "phone_number": norm_phone, "expires_in_seconds": 300}
    if MOCK_AWS:
        resp["dev_otp_hint"] = "123456"
    return resp


def _find_or_create_user(phone_number: str, name: str = None) -> dict:
    if MOCK_AWS:
        db = load_local_db()
        users = db.setdefault("FasalKavach_Users", [])
        existing = next(
            (u for u in users if normalize_phone(u["phone_number"]) == phone_number),
            None,
        )
        if existing:
            return existing

        new_user = {
            "user_id": f"user-{uuid.uuid4().hex[:8]}",
            "name": (name or "Kisan User").strip(),
            "phone_number": phone_number,
            "role": "FARMER",
            "assigned_cluster_ids": [],
            "panchayat_name": "",
            "district": "",
            "state": "Bihar",
            "status": "ACTIVE",
            "created_at": datetime.now(IST).isoformat(timespec="seconds"),
        }
        users.append(new_user)
        save_local_db(db)
        return new_user

    import boto3
    from boto3.dynamodb.conditions import Key

    dynamodb = boto3.resource("dynamodb", region_name=AWS_REGION)
    table = dynamodb.Table("FasalKavach_Users")
    res = table.query(
        IndexName="PhoneIndex",
        KeyConditionExpression=Key("phone_number").eq(phone_number),
    )
    items = res.get("Items", [])
    if items:
        return items[0]

    new_user = {
        "user_id": f"user-{uuid.uuid4().hex[:8]}",
        "name": (name or "Kisan User").strip(),
        "phone_number": phone_number,
        "role": "FARMER",
        "assigned_cluster_ids": [],
        "panchayat_name": "",
        "district": "",
        "state": "Bihar",
        "status": "ACTIVE",
        "created_at": datetime.now(IST).isoformat(timespec="seconds"),
    }
    table.put_item(Item=new_user)
    return new_user


def verify_otp(phone_number: str, otp: str, name: str = None) -> dict:
    norm_phone = normalize_phone(phone_number)
    otp_clean = str(otp or "").strip()

    pending = _PENDING_OTPS.get(norm_phone)
    if MOCK_AWS:
        if otp_clean != "123456" and (not pending or pending["otp"] != otp_clean):
            raise PermissionError("Invalid OTP (use 123456 in MOCK_AWS=true mode)")
    else:
        if not pending or pending["expires_at"] < time.time() or pending["otp"] != otp_clean:
            raise PermissionError("Invalid or expired OTP")

    _PENDING_OTPS.pop(norm_phone, None)
    user = _find_or_create_user(norm_phone, name=name)
    if user.get("status") != "ACTIVE":
        raise PermissionError("Account is not active; contact Admin")

    token = create_jwt(user)
    return {"token": token, "user": user}


def filter_plots_for_user(plots: list, user: dict) -> list:
    role = (user.get("role") or "FARMER").upper()
    if role == "ADMIN":
        return list(plots)
    if role == "SARPANCH":
        allowed = set(user.get("assigned_cluster_ids") or [])
        return [p for p in plots if p.get("cluster_id") in allowed]
    # FARMER: strictly own phone_number plots
    user_phone = normalize_phone(user["phone_number"])
    return [
        p
        for p in plots
        if p.get("phone_number") and normalize_phone(p["phone_number"]) == user_phone
    ]


def can_access_plot(user: dict, plot: dict) -> bool:
    role = (user.get("role") or "FARMER").upper()
    if role == "ADMIN":
        return True
    if role == "SARPANCH":
        return plot.get("cluster_id") in set(user.get("assigned_cluster_ids") or [])
    return normalize_phone(plot.get("phone_number", "")) == normalize_phone(
        user["phone_number"]
    )


def authorize_plot_creation(user: dict, payload: dict, cluster_id: str) -> dict:
    """
    Validates who can register a plot and tags registration metadata:
      - FARMER: can only self-register under their own verified phone number.
      - SARPANCH: can proxy-register any farmer inside their assigned Panchayat/cluster_ids.
      - ADMIN: can register in any cluster.
    """
    role = (user.get("role") or "FARMER").upper()

    if role == "FARMER":
        return {
            "phone_number": normalize_phone(user["phone_number"]),
            "registered_by_user_id": user["user_id"],
            "registered_by_role": "FARMER",
            "registration_mode": "SELF",
        }

    target_phone = normalize_phone(payload.get("phone_number", user["phone_number"]))

    if role == "SARPANCH":
        allowed = set(user.get("assigned_cluster_ids") or [])
        if allowed and cluster_id not in allowed:
            raise PermissionError(
                f"Sarpanch is scoped to {sorted(allowed)}; cannot register plot in '{cluster_id}'."
            )
        return {
            "phone_number": target_phone,
            "registered_by_user_id": user["user_id"],
            "registered_by_role": "SARPANCH",
            "registration_mode": "PROXY",
        }

    if role == "ADMIN":
        mode = (
            "SELF"
            if target_phone == normalize_phone(user["phone_number"])
            else "PROXY"
        )
        return {
            "phone_number": target_phone,
            "registered_by_user_id": user["user_id"],
            "registered_by_role": "ADMIN",
            "registration_mode": mode,
        }

    raise PermissionError(f"Unsupported role: {role}")


def assign_sarpanch_role(
    admin_user: dict,
    phone_number: str,
    name: str,
    assigned_cluster_ids: list,
    panchayat_name: str = "",
    district: str = "",
    state: str = "Bihar",
) -> dict:
    if (admin_user.get("role") or "").upper() != "ADMIN":
        raise PermissionError("Only ADMIN users can assign Sarpanch roles")

    norm_phone = normalize_phone(phone_number)
    if not assigned_cluster_ids:
        raise ValueError("assigned_cluster_ids must contain at least one cluster_id")

    if MOCK_AWS:
        db = load_local_db()
        users = db.setdefault("FasalKavach_Users", [])
        existing = next(
            (u for u in users if normalize_phone(u["phone_number"]) == norm_phone),
            None,
        )
        if existing:
            existing["name"] = name or existing["name"]
            existing["role"] = "SARPANCH"
            existing["assigned_cluster_ids"] = list(assigned_cluster_ids)
            existing["panchayat_name"] = panchayat_name or existing.get("panchayat_name", "")
            existing["district"] = district or existing.get("district", "")
            existing["state"] = state or existing.get("state", "Bihar")
            existing["status"] = "ACTIVE"
            user_record = existing
        else:
            user_record = {
                "user_id": f"user-sarpanch-{uuid.uuid4().hex[:6]}",
                "name": name,
                "phone_number": norm_phone,
                "role": "SARPANCH",
                "assigned_cluster_ids": list(assigned_cluster_ids),
                "panchayat_name": panchayat_name,
                "district": district,
                "state": state,
                "status": "ACTIVE",
                "created_at": datetime.now(IST).isoformat(timespec="seconds"),
            }
            users.append(user_record)
        save_local_db(db)
        return user_record

    import boto3

    dynamodb = boto3.resource("dynamodb", region_name=AWS_REGION)
    table = dynamodb.Table("FasalKavach_Users")
    user_record = {
        "user_id": f"user-sarpanch-{uuid.uuid4().hex[:6]}",
        "name": name,
        "phone_number": norm_phone,
        "role": "SARPANCH",
        "assigned_cluster_ids": list(assigned_cluster_ids),
        "panchayat_name": panchayat_name,
        "district": district,
        "state": state,
        "status": "ACTIVE",
        "created_at": datetime.now(IST).isoformat(timespec="seconds"),
    }
    table.put_item(Item=user_record)
    return user_record
