import { useRef, useState } from "react";
import { MessageCircle, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

interface Msg { role: "user" | "assistant"; text: string }

export default function Assistant() {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const sid = useRef(`s-${Math.random().toString(36).slice(2)}`);

  // SSE stream (fetch + reader is required for streaming; not a data query)
  const send = async () => {
    const q = text.trim();
    if (!q || busy) return;
    setText("");
    setBusy(true);
    setMsgs((m) => [...m, { role: "user", text: q }, { role: "assistant", text: "" }]);
    try {
      const res = await fetch("/api/chat/stream", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ session_id: sid.current, message: q }) });
      if (!res.ok || !res.body) throw new Error();
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const parts = buf.split("\n\n");
        buf = parts.pop() ?? "";
        for (const p of parts) {
          const d = p.replace(/^data: /, "");
          if (d === "[DONE]") continue;
          const j = JSON.parse(d) as { t?: string; error?: string };
          setMsgs((m) => { const c = [...m]; c[c.length - 1] = { role: "assistant", text: c[c.length - 1].text + (j.t ?? j.error ?? "") }; return c; });
        }
      }
    } catch {
      setMsgs((m) => { const c = [...m]; c[c.length - 1] = { role: "assistant", text: "المساعد غير متاح حاليًا، حاول لاحقًا." }; return c; });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet>
      <SheetTrigger render={<Button className="fixed bottom-6 left-6 z-40 h-12 gap-2 rounded-full bg-leaf-deep px-5 text-base text-white shadow-md hover:bg-forest" data-testid="assistant-open-button" />}>
        مساعد العامل الذكي <MessageCircle className="size-5" />
      </SheetTrigger>
      <SheetContent side="left" className="flex w-full flex-col sm:max-w-md" dir="rtl" data-testid="assistant-sheet">
        <SheetHeader>
          <SheetTitle>مساعد العامل الذكي</SheetTitle>
          <SheetDescription>يجيب عن أسئلة الري والتطبيق (قراءة فقط). لا يستطيع تشغيل المضخة أو تغيير الإعدادات.</SheetDescription>
        </SheetHeader>
        <div className="flex-1 space-y-2 overflow-y-auto px-4" data-testid="assistant-messages">
          {msgs.length === 0 && <p className="text-sm text-moss">مثال: لماذا أوصى ريّان بتأجيل ري المنطقة B؟</p>}
          {msgs.map((m, i) => (
            <div key={i} className={`max-w-[90%] whitespace-pre-wrap rounded-lg px-3 py-2 text-sm ${m.role === "user" ? "mr-auto bg-forest text-cream" : "ml-auto bg-meadow text-forest"}`}>{m.text || "…"}</div>
          ))}
        </div>
        <form className="flex gap-2 p-4" onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="اكتب سؤالك…" data-testid="assistant-input" />
          <Button type="submit" size="icon" disabled={busy} aria-label="إرسال" data-testid="assistant-send"><Send className="size-4" /></Button>
        </form>
      </SheetContent>
    </Sheet>
  );
}
