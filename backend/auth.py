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

from ai_providers import send_telegram_text, send_textbee_sms, send_twilio_sms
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


def _hash_otp(phone_number: str, otp: str) -> str:
    return hmac.new(
        JWT_SECRET.encode("utf-8"),
        f"{phone_number}:{otp}".encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()


def request_otp(phone_number: str) -> dict:
    norm_phone = normalize_phone(phone_number)
    otp_fallback_echo = os.getenv("OTP_FALLBACK_ECHO", "false").lower() == "true"
    otp = "123456" if MOCK_AWS else f"{secrets.randbelow(900000) + 100000}"
    expires_at = int(time.time()) + 300
    delivery_channel = "mock"
    delivery_error = None

    if MOCK_AWS:
        _PENDING_OTPS[norm_phone] = {
            "otp": otp,
            "expires_at": expires_at,
        }
    else:
        import boto3

        dynamodb = boto3.resource("dynamodb", region_name=AWS_REGION)
        otp_table = dynamodb.Table("FasalKavach_Otps")
        otp_table.put_item(
            Item={
                "phone_number": norm_phone,
                "otp_hash": _hash_otp(norm_phone, otp),
                "expires_at": expires_at,
                "ttl_epoch": expires_at + 60,
            }
        )

        otp_msg = f"FasalKavach login OTP for {norm_phone}: {otp}. Valid for 5 minutes."
        tg_res = send_telegram_text(otp_msg)
        textbee_res = send_textbee_sms(norm_phone, otp_msg)
        twilio_res = None if (textbee_res and textbee_res.get("status") == "dispatched_textbee") else send_twilio_sms(norm_phone, otp_msg)
        if textbee_res and textbee_res.get("status") == "dispatched_textbee":
            delivery_channel = "textbee_sms"
        elif twilio_res and twilio_res.get("status") == "dispatched_twilio":
            delivery_channel = "twilio_sms"
        elif tg_res and tg_res.get("status") == "dispatched_telegram":
            delivery_channel = "telegram"
        else:
            try:
                sns = boto3.client("sns", region_name=AWS_REGION)
                sns.publish(
                    PhoneNumber=norm_phone,
                    Message=otp_msg,
                    MessageAttributes={
                        "AWS.SNS.SMS.SMSType": {
                            "DataType": "String",
                            "StringValue": "Transactional",
                        }
                    },
                )
                delivery_channel = "aws_sns"
            except Exception as exc:
                delivery_channel = "fallback_pending_sms"
                delivery_error = str(exc)

    resp = {
        "sent": True,
        "phone_number": norm_phone,
        "expires_in_seconds": 300,
        "delivery_channel": delivery_channel,
    }
    if delivery_error:
        resp["delivery_notice"] = delivery_error
    if MOCK_AWS or otp_fallback_echo or delivery_channel == "fallback_pending_sms":
        resp["dev_otp_hint"] = otp if not MOCK_AWS else "123456"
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

    if MOCK_AWS:
        pending = _PENDING_OTPS.get(norm_phone)
        if otp_clean != "123456" and (not pending or pending["otp"] != otp_clean):
            raise PermissionError("Invalid OTP (use 123456 in MOCK_AWS=true mode)")
        _PENDING_OTPS.pop(norm_phone, None)
    else:
        import boto3

        dynamodb = boto3.resource("dynamodb", region_name=AWS_REGION)
        otp_table = dynamodb.Table("FasalKavach_Otps")
        item = otp_table.get_item(Key={"phone_number": norm_phone}).get("Item")
        if (
            not item
            or int(item.get("expires_at", 0)) < int(time.time())
            or not hmac.compare_digest(item.get("otp_hash", ""), _hash_otp(norm_phone, otp_clean))
        ):
            raise PermissionError("Invalid or expired OTP")
        otp_table.delete_item(Key={"phone_number": norm_phone})

    user = _find_or_create_user(norm_phone, name=name)
    if user.get("status") != "ACTIVE":
        raise PermissionError("Account is not active; contact Admin")

    token = create_jwt(user)
    return {"token": token, "user": user}


def _is_plot_visible_to_sarpanch(plot: dict, user: dict) -> bool:
    allowed = set(user.get("assigned_cluster_ids") or [])
    if plot.get("cluster_id") not in allowed:
        return False
    # Keep individual self-registered farmers strictly separate from Sarpanch views
    if plot.get("managed_by_sarpanch") is False:
        return False
    source_role = (plot.get("source_role") or "").upper()
    reg_role = (plot.get("registered_by_role") or "").upper()
    access_type = (plot.get("access_type") or "").lower()
    if source_role == "FARMER" or reg_role == "FARMER":
        return False
    if access_type in ("individual", "individual_multi_plot") and plot.get("managed_by_sarpanch") is not True:
        return False
    if plot.get("sarpanch_phone") and user.get("phone_number"):
        try:
            if normalize_phone(plot["sarpanch_phone"]) != normalize_phone(user["phone_number"]):
                return False
        except ValueError:
            pass
    return True


def filter_plots_for_user(plots: list, user: dict) -> list:
    role = (user.get("role") or "FARMER").upper()
    if role == "ADMIN":
        return list(plots)
    if role == "SARPANCH":
        return [p for p in plots if _is_plot_visible_to_sarpanch(p, user)]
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
        return _is_plot_visible_to_sarpanch(plot, user)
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
        requested_source = (payload.get("source_role") or "").upper()
        managed_flag = payload.get("managed_by_sarpanch")
        if requested_source == "FARMER" or managed_flag is False:
            return {
                "phone_number": target_phone,
                "registered_by_user_id": user["user_id"],
                "registered_by_role": "FARMER",
                "registration_mode": "SELF",
            }
        if requested_source == "SARPANCH" or managed_flag is True:
            return {
                "phone_number": target_phone,
                "registered_by_user_id": user["user_id"],
                "registered_by_role": "SARPANCH",
                "registration_mode": "PROXY",
            }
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
    from boto3.dynamodb.conditions import Key

    dynamodb = boto3.resource("dynamodb", region_name=AWS_REGION)
    table = dynamodb.Table("FasalKavach_Users")
    existing_items = table.query(
        IndexName="PhoneIndex",
        KeyConditionExpression=Key("phone_number").eq(norm_phone),
    ).get("Items", [])
    existing = existing_items[0] if existing_items else None
    user_record = {
        "user_id": existing["user_id"] if existing else f"user-sarpanch-{uuid.uuid4().hex[:6]}",
        "name": name or (existing.get("name") if existing else "Sarpanch"),
        "phone_number": norm_phone,
        "role": "SARPANCH",
        "assigned_cluster_ids": list(assigned_cluster_ids),
        "panchayat_name": panchayat_name or (existing.get("panchayat_name", "") if existing else ""),
        "district": district or (existing.get("district", "") if existing else ""),
        "state": state or (existing.get("state", "Bihar") if existing else "Bihar"),
        "status": "ACTIVE",
        "created_at": existing["created_at"] if existing else datetime.now(IST).isoformat(timespec="seconds"),
    }
    table.put_item(Item=user_record)
    return user_record


def list_all_users() -> list:
    if MOCK_AWS:
        return load_local_db().get("FasalKavach_Users", [])

    import boto3

    dynamodb = boto3.resource("dynamodb", region_name=AWS_REGION)
    return dynamodb.Table("FasalKavach_Users").scan().get("Items", [])
