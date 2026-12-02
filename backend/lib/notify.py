"""Outbound SMS alerts via Twilio Messages REST API (httpx, non-blocking). Keys from env; never logged."""
import asyncio
import os

import httpx

from lib.db import db
from lib.state import get_settings, log, new_id, now

_tasks: set = set()


def sender(s: dict | None = None) -> str:
    """Sender set in Settings wins; falls back to the TWILIO_FROM_NUMBER secret."""
    return ((s or {}).get("sms_from_number") or os.environ.get("TWILIO_FROM_NUMBER") or "").strip()


def configured(s: dict | None = None) -> bool:
    return bool(os.environ.get("TWILIO_ACCOUNT_SID") and os.environ.get("TWILIO_AUTH_TOKEN") and sender(s))


def mask(phone: str) -> str:
    return phone[:4] + "•" * max(len(phone) - 7, 0) + phone[-3:]


async def send_sms(to: str, body: str, s: dict | None = None) -> tuple[str, str]:
    """Returns (status, detail). status: sent | failed | not_configured."""
    if not configured(s):
        return "not_configured", "مفاتيح خدمة الرسائل غير مضافة بعد"
    sid = os.environ["TWILIO_ACCOUNT_SID"]
    try:
        async with httpx.AsyncClient(timeout=15) as c:
            r = await c.post(f"https://api.twilio.com/2010-04-01/Accounts/{sid}/Messages.json",
                             auth=(sid, os.environ["TWILIO_AUTH_TOKEN"]),
                             data={"To": to, "From": sender(s), "Body": body})
        if r.status_code in (200, 201):
            return "sent", r.json().get("sid", "")
        return "failed", str(r.json().get("message", r.text))[:200]
    except httpx.HTTPError as e:
        return "failed", f"تعذر الاتصال بخدمة الرسائل: {type(e).__name__}"


async def notify_all(kind: str, body: str, ref: str | None = None) -> list[dict]:
    s = await get_settings()
    out = []
    for phone in s.get("alert_phones") or []:
        status, detail = await send_sms(phone, body, s)
        rec = {"id": new_id(), "kind": kind, "ref": ref, "to": mask(phone), "status": status, "detail": detail if status != "sent" else "",
               "body": body, "at": now()}
        await db.notifications.insert_one(rec)
        out.append({k: v for k, v in rec.items() if k != "_id"})
    await log("sms_alert", {"kind": kind, "ref": ref, "results": [o["status"] for o in out]}, actor="system")
    return out


def fire(kind: str, body: str, ref: str | None = None):
    """Schedule without blocking the device request."""
    t = asyncio.create_task(notify_all(kind, body, ref))
    _tasks.add(t)
    t.add_done_callback(_tasks.discard)
