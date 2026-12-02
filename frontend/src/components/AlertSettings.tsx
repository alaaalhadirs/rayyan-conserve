import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Send, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError, apiGet, apiPost, apiPut } from "@/lib/api";
import { fmtTime } from "@/lib/format";
import type { Notification, Notifications, Settings } from "@/lib/types";

const err = (e: unknown) => (e instanceof ApiError ? String((e.body as { detail?: string })?.detail ?? "خطأ") : "خطأ في الاتصال");
const STATUS: Record<Notification["status"], string> = { sent: "أُرسلت", failed: "فشل الإرسال", not_configured: "لم تُرسل — خدمة الرسائل غير مفعلة" };

export default function AlertSettings({ settings, pin }: { settings?: Settings; pin: string }) {
  const qc = useQueryClient();
  const [phones, setPhones] = useState<string[]>([]);
  const [price, setPrice] = useState("");
  const [from, setFrom] = useState("");
  const [waOn, setWaOn] = useState(true);
  const [waFrom, setWaFrom] = useState("");
  const [waTpl, setWaTpl] = useState("");
  const n = useQuery({ queryKey: ["notifications"], queryFn: () => apiGet<Notifications>("/notifications") });
  useEffect(() => {
    if (!settings) return;
    setPhones(settings.alert_phones.length ? settings.alert_phones : [""]);
    setPrice(settings.water_price_sar_m3 == null ? "" : String(settings.water_price_sar_m3));
    setFrom(settings.sms_from_number ?? "");
    setWaOn(settings.whatsapp_enabled ?? true);
    setWaFrom(settings.whatsapp_from ?? "");
    setWaTpl(settings.whatsapp_content_sid ?? "");
  }, [settings]);

  const save = useMutation({
    mutationFn: () => apiPut<{ alert_phones: string[] }>("/settings/alerts", { pin, alert_phones: phones.map((p) => p.trim()).filter(Boolean), water_price_sar_m3: price === "" ? null : Number(price), sms_from_number: from.trim(), whatsapp_enabled: waOn, whatsapp_from: waFrom.trim(), whatsapp_content_sid: waTpl.trim() }),
    onSuccess: (r) => { toast.success("تم حفظ أرقام التنبيه وسعر المياه"); setPhones(r.alert_phones.length ? r.alert_phones : [""]); ["settings", "reports-weekly", "notifications"].forEach((k) => qc.invalidateQueries({ queryKey: [k] })); },
    onError: (e) => toast.error(err(e)),
  });
  const test = useMutation({
    mutationFn: () => apiPost<{ configured: boolean; results: Notification[] }>("/notifications/test", { pin }),
    onSuccess: (r) => { r.results.some((x) => x.status === "sent") ? toast.success(r.results.some((x) => x.channel === "whatsapp") ? "وصلت الرسالة عبر واتساب" : "أُرسلت رسالة الاختبار") : toast.warning(r.configured ? "تعذر إرسال بعض الرسائل" : "خدمة الرسائل غير مفعلة بعد — لم تُرسل رسائل"); qc.invalidateQueries({ queryKey: ["notifications"] }); },
    onError: (e) => toast.error(err(e)),
  });

  return (
    <section id="alerts" className="rounded-xl border border-line bg-white p-5" data-testid="settings-alerts">
      <h2 className="mb-1 text-base font-bold">تنبيهات الجوال وتكلفة المياه</h2>
      <p className="text-xs text-moss">عند اكتشاف تسرب أو تدفق غير طبيعي تصل رسالة نصية SMS لكل رقم هنا، حتى لو التطبيق مغلق.</p>
      <p className={`mt-2 inline-block rounded-md px-2 py-1 text-xs ${n.data?.configured ? "bg-meadow text-forest" : "bg-[#fef3c7] text-[#78350f]"}`} data-testid="sms-configured">
        {n.data?.configured ? "خدمة الرسائل مفعلة" : "خدمة الرسائل غير مفعلة بعد — أضف مفاتيح Twilio لتفعيل الإرسال الفعلي"}
      </p>
      <div className="mt-3 space-y-2">
        <Label>أرقام الجوال (الصيغة الدولية، مثل ‎+9665XXXXXXXX)</Label>
        {phones.map((p, i) => (
          <div key={i} className="flex items-center gap-2">
            <Input dir="ltr" inputMode="tel" className="num w-56 text-left" value={p} placeholder="+9665XXXXXXXX"
              onChange={(e) => setPhones(phones.map((x, j) => (j === i ? e.target.value : x)))} data-testid={`alert-phone-input-${i}`} />
            <Button size="icon-sm" variant="ghost" aria-label="حذف الرقم" onClick={() => setPhones(phones.length > 1 ? phones.filter((_, j) => j !== i) : [""])} data-testid={`alert-phone-remove-${i}`}><Trash2 className="size-4" /></Button>
          </div>
        ))}
        <Button size="sm" variant="outline" disabled={phones.length >= 10} onClick={() => setPhones([...phones, ""])} data-testid="alert-phone-add"><Plus className="size-4" />إضافة رقم</Button>
      </div>
      <div className="mt-4 max-w-md">
        <Label>رقم المُرسِل (Twilio)</Label>
        <Input dir="ltr" className="num w-56 text-left" value={from} onChange={(e) => setFrom(e.target.value)} placeholder="+1XXXXXXXXXX" data-testid="sms-from-input" />
        <p className="mt-1 text-[11px] text-moss" data-testid="sms-from-hint">
          يجب أن يكون رقمًا مشترى من Twilio (أو اسم مرسل مسجّل لديهم). رقم جوالك الشخصي يُستخدم كمستلم فقط ولا يمكن الإرسال منه.
          {n.data?.sender_source === "secret" && !from && " حاليًا يُستخدم الرقم المحفوظ في المفاتيح."}
        </p>
      </div>
      <div className="mt-4 max-w-md rounded-lg border border-line bg-cream/60 p-3" data-testid="whatsapp-settings">
        <label className="flex items-center gap-2 text-sm font-medium">
          <Checkbox checked={waOn} onCheckedChange={(v) => setWaOn(v === true)} data-testid="whatsapp-enabled" />
          واتساب كخيار احتياطي إذا فشلت الرسالة النصية
        </label>
        <Label className="mt-3 block">رقم واتساب المُرسِل (Twilio)</Label>
        <Input dir="ltr" className="num w-56 text-left" value={waFrom} disabled={!waOn} onChange={(e) => setWaFrom(e.target.value)} placeholder="+14155238886" data-testid="whatsapp-from-input" />
        <p className="mt-1 text-[11px] text-moss" data-testid="whatsapp-hint">
          {n.data?.whatsapp_sandbox
            ? "يُستخدم حاليًا رقم الاختبار من Twilio (‎+14155238886). لكي تصلك الرسائل: أرسل من جوالك كلمة الانضمام (join …) الظاهرة في Twilio Console ← Messaging ← Try WhatsApp إلى هذا الرقم مرة واحدة."
            : "رقم واتساب معتمد في حسابك على Twilio."}
        </p>
        <Label className="mt-3 block">معرّف قالب واتساب المعتمد (Content SID)</Label>
        <Input dir="ltr" className="num w-72 text-left" value={waTpl} disabled={!waOn} onChange={(e) => setWaTpl(e.target.value)} placeholder="HXxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx" data-testid="whatsapp-template-input" />
        <p className="mt-1 text-[11px] text-moss">واتساب يشترط قالبًا معتمدًا للرسائل التي يبدأها النظام. أنشئ قالبًا في Twilio ← Content Template Builder فيه متغير واحد {"{{1}}"} لنص التنبيه، ثم الصق معرّفه هنا.</p>
      </div>
      <div className="mt-4 max-w-xs">
        <Label>سعر المياه (ريال لكل متر مكعب)</Label>
        <Input type="number" step="0.01" min="0" className="num" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="مثال: 6" data-testid="water-price-input" />
        <p className="mt-1 text-[11px] text-moss">من فاتورة المياه. يُستخدم لحساب التكلفة الأسبوعية في التقارير؛ اتركه فارغًا لإخفاء التكلفة.</p>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button onClick={() => save.mutate()} disabled={!pin || save.isPending} data-testid="alert-settings-save">حفظ</Button>
        <Button variant="outline" onClick={() => test.mutate()} disabled={!pin || test.isPending} data-testid="alert-test-sms"><Send className="size-4" />إرسال رسالة اختبار</Button>
        {!pin && <span className="self-center text-xs text-moss">أدخل رمز التشغيل في أعلى الصفحة للحفظ.</span>}
      </div>
      <h3 className="mt-5 text-sm font-bold">آخر الرسائل</h3>
      {n.data?.items.length ? (
        <ul className="mt-1 space-y-1 text-xs" data-testid="sms-log">
          {n.data.items.map((x) => (
            <li key={x.id} className="flex flex-wrap gap-x-2"><span className="num" dir="ltr">{x.to}</span><span>{x.kind === "test" ? "اختبار" : "تسرب"}</span><span className="rounded bg-cream px-1">{x.channel === "whatsapp" ? "واتساب" : "SMS"}</span>
              <span className={x.status === "sent" ? "text-leaf-deep" : "text-[#b45309]"}>{STATUS[x.status]}</span>
              {x.detail && <span className="text-moss">{x.detail}</span>}<span className="num text-moss">{fmtTime(x.at)}</span></li>
          ))}
        </ul>
      ) : <p className="mt-1 text-xs text-moss" data-testid="sms-log-empty">لا توجد رسائل بعد.</p>}
    </section>
  );
}
