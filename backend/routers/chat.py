"""RAYYAN assistant (Gemini via Emergent LLM key). Read-only: no tools, no commands."""
import json
import os

from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from lib import engine
from lib.db import db
from lib.state import get_settings, now, zone_states

router = APIRouter()

SYSTEM = """أنت «مساعد ريّان»، مساعد لمنصة ري ذكية تهدف لترشيد المياه. أجب بالعربية أو الإنجليزية حسب لغة المستخدم، باختصار ووضوح.
قواعد صارمة: لا تستطيع تشغيل المضخة أو تغيير الإعدادات أو تجاوز السلامة. لا تخترع قراءات حساسات أو نسب توفير أو دقة نموذج.
إذا سُئلت عن تشغيل الري فوجّه المستخدم لأزرار لوحة التشغيل. النموذج RandomForest يتنبأ بتغير الرطوبة بعد الري ومدرب على بيانات محاكاة.
بيانات النظام الحالية (للقراءة فقط):
"""


class ChatBody(BaseModel):
    session_id: str
    message: str


@router.post("/chat/stream")
async def chat_stream(body: ChatBody):
    from emergentintegrations.llm.chat import LlmChat, StreamDone, TextDelta, UserMessage
    key = os.environ.get("EMERGENT_LLM_KEY")
    if not key:
        raise HTTPException(503, "المساعد غير مهيأ")
    s = await get_settings()
    st = await zone_states(s)
    ctx = {"mode": s["mode"], "zones": {engine.ZONE_NAMES[z]: (None if not v else {"vwc": v["pre_vwc"], "at": v["issued_at"], "source": v["source"]}) for z, v in st.items()},
           "model": {"r2_test_on_simulated_data": round(engine.info()["test_metrics"]["r2"], 3), "horizon_min": engine.info()["horizon_min"]},
           "baseline_set": bool(s.get("baseline"))}
    hist = await db.chat.find({"session_id": body.session_id}, {"_id": 0}).sort("at", 1).to_list(20)
    sysmsg = SYSTEM + json.dumps(ctx, ensure_ascii=False)
    if hist:
        sysmsg += "\nالمحادثة السابقة:\n" + "\n".join(f"{h['role']}: {h['text']}" for h in hist[-10:])
    chat = LlmChat(api_key=key, session_id=body.session_id, system_message=sysmsg).with_model("gemini", "gemini-3-flash-preview")
    await db.chat.insert_one({"session_id": body.session_id, "role": "user", "text": body.message, "at": now()})

    async def gen():
        full = ""
        try:
            async for ev in chat.stream_message(UserMessage(text=body.message)):
                if isinstance(ev, TextDelta):
                    full += ev.content
                    yield f"data: {json.dumps({'t': ev.content}, ensure_ascii=False)}\n\n"
                elif isinstance(ev, StreamDone):
                    break
        except Exception:
            yield f"data: {json.dumps({'error': 'المساعد غير متاح حاليًا، حاول لاحقًا.'}, ensure_ascii=False)}\n\n"
        if full:
            await db.chat.insert_one({"session_id": body.session_id, "role": "assistant", "text": full, "at": now()})
        yield "data: [DONE]\n\n"

    return StreamingResponse(gen(), media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})
