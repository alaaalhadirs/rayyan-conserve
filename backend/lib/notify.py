"""Outbound SMS alerts via Twilio Messages REST API (httpx, non-blocking). Keys from env; never logged."""
import asyncio
import json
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


WA_SANDBOX = "+14155238886"  # Twilio WhatsApp sandbox sender


def wa_sender(s: dict | None = None) -> str:
    return ((s or {}).get("whatsapp_from") or WA_SANDBOX).strip()


async def send_whatsapp(to: str, body: str, s: dict | None = None) -> tuple[str, str]:
    # WhatsApp business-initiated messages need an approved template (ContentSid); {{1}} receives the alert text.
    sid = ((s or {}).get("whatsapp_content_sid") or "").strip()
    extra = {"ContentSid": sid, "ContentVariables": json.dumps({"1": body[:1000]}, ensure_ascii=False)} if sid else None
    return await send_sms(f"whatsapp:{to}", body, s, frm=f"whatsapp:{wa_sender(s)}", extra=extra)


async def send_sms(to: str, body: str, s: dict | None = None, frm: str | None = None, extra: dict | None = None) -> tuple[str, str]:
    """Returns (status, detail). status: sent | failed | not_configured."""
    if not configured(s):
        return "not_configured", "مفاتيح خدمة الرسائل غير مضافة بعد"
    sid = os.environ["TWILIO_ACCOUNT_SID"]
    try:
        async with httpx.AsyncClient(timeout=15) as c:
            r = await c.post(f"https://api.twilio.com/2010-04-01/Accounts/{sid}/Messages.json",
                             auth=(sid, os.environ["TWILIO_AUTH_TOKEN"]),
                             data={"To": to, "From": frm or sender(s), **(extra or {"Body": body})})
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
        tries = [("sms", status, detail)]
        if status != "sent" and s.get("whatsapp_enabled", True):  # WhatsApp only as a backup when the text failed
            wst, wdet = await send_whatsapp(phone, body, s)
            tries.append(("whatsapp", wst, wdet))
        for channel, st, det in tries:
            rec = {"id": new_id(), "kind": kind, "ref": ref, "to": mask(phone), "channel": channel, "status": st,
                   "detail": det if st != "sent" else "", "body": body, "at": now()}
            await db.notifications.insert_one(rec)
            out.append({k: v for k, v in rec.items() if k != "_id"})
    await log("sms_alert", {"kind": kind, "ref": ref, "results": [o["status"] for o in out]}, actor="system")
    return out


def fire(kind: str, body: str, ref: str | None = None):
    """Schedule without blocking the device request."""
    t = asyncio.create_task(notify_all(kind, body, ref))
    _tasks.add(t)
    t.add_done_callback(_tasks.discard)
