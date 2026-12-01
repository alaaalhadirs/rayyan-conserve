import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, CircleX, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { apiPost, ApiError } from "@/lib/api";
import { liters, pct, zoneName } from "@/lib/format";
import type { Experience, ShareEval, ShareOffer } from "@/lib/types";

const STEPS = ["التجربة الأصلية", "المقارنة", "نقل التجربة", "اختبار ومحاكاة", "التقييم والحفظ"];
const errMsg = (e: unknown) => (e instanceof ApiError ? String((e.body as { detail?: string })?.detail ?? "حدث خطأ") : "حدث خطأ");

interface Props { offer: ShareOffer; onClose: () => void; onTransfer: (on: boolean) => void }

export default function ShareFlow({ offer, onClose, onTransfer }: Props) {
  const qc = useQueryClient();
  const [step, setStep] = useState(0);
  const e = offer.experience;
  const ev = useMutation({
    mutationFn: () => apiPost<ShareEval>(`/experiences/${e.id}/simulate?target_zone=${offer.target_zone}`),
    onError: (x) => toast.error(errMsg(x)),
  });
  const adopt = useMutation({
    mutationFn: () => apiPost<Experience>(`/experiences/${e.id}/adopt?target_zone=${offer.target_zone}`),
    onSuccess: () => { toast.success("تجربة ناجحة — تم الحفظ إلى ذاكرة النظام."); qc.invalidateQueries({ queryKey: ["dashboard"] }); qc.invalidateQueries({ queryKey: ["memory"] }); },
    onError: (x) => toast.error(errMsg(x)),
  });
  const go = (n: number) => {
    setStep(n);
    onTransfer(n === 2);
    if (n === 1 && !ev.data) ev.mutate();
  };
  const r = ev.data;

  return (
    <section className="rounded-xl border border-leaf/40 bg-white p-5" data-testid="share-flow">
      <div className="flex items-center justify-between">
        <h3 className="text-base font-bold text-forest">مشاركة تجربة: {zoneName(e.source_zone)} ← {zoneName(offer.target_zone)}</h3>
        <Button size="icon-sm" variant="ghost" onClick={() => { onTransfer(false); onClose(); }} aria-label="إغلاق" data-testid="share-close"><X className="size-4" /></Button>
      </div>
      <ol className="mt-3 flex flex-wrap gap-1 text-[11px]" aria-label="مراحل المشاركة">
        {STEPS.map((s, i) => (
          <li key={s} className={`rounded px-2 py-0.5 ${i === step ? "bg-forest text-cream" : i < step ? "bg-meadow text-forest" : "bg-cream text-moss"}`}>{i + 1}. {s}</li>
        ))}
      </ol>

      {step === 0 && (
        <div className="mt-4 space-y-2 text-sm" data-testid="share-step-original">
          <dl className="grid grid-cols-2 gap-2">
            <dt className="text-moss">الرطوبة الابتدائية</dt><dd className="num">{pct(e.initial_vwc)}</dd>
            <dt className="text-moss">كمية المياه</dt><dd className="num">{liters(e.strategy.volume_l)}</dd>
            <dt className="text-moss">مدة الري</dt><dd className="num">{e.strategy.duration_min} دقيقة</dd>
            <dt className="text-moss">الرطوبة بعد الري</dt><dd className="num">{pct(e.after_vwc)}</dd>
            <dt className="text-moss">الرطوبة بعد 24 ساعة</dt><dd className="num">{pct(e.after_24h_vwc)}</dd>
            <dt className="text-moss">أدنى رطوبة خلال 24 ساعة</dt><dd className="num">{pct(e.min_24h_vwc ?? null)}</dd>
            <dt className="text-moss">التبخر-نتح 12 ساعة</dt><dd className="num">{e.conditions.et0_12h_mm} mm</dd>
            <dt className="text-moss">التاريخ</dt><dd className="num">{new Date(e.date).toLocaleString("ar")}</dd>
          </dl>
          <p className="text-xs text-moss">حالة التحقق: {e.basis}</p>
          <Button onClick={() => go(1)} data-testid="share-next-compare">مقارنة المنطقتين</Button>
        </div>
      )}

      {step === 1 && (
        <div className="mt-4 text-sm" data-testid="share-step-compare">
          {!r ? <p className="text-moss">جارٍ المقارنة…</p> : (
            <>
              <table className="w-full text-center text-xs">
                <thead className="text-moss"><tr><th className="p-1 text-right">العامل</th><th>{zoneName(e.source_zone)}</th><th>{zoneName(offer.target_zone)}</th><th>متقارب</th></tr></thead>
                <tbody className="num">
                  {r.comparison.map((c) => (
                    <tr key={c.name} className="border-t border-line"><td className="p-1 text-right font-sans">{c.name}</td>
                      <td>{c.unit === "vwc" ? pct(c.source) : c.source}</td><td>{c.unit === "vwc" ? pct(c.target) : c.target}</td>
                      <td>{c.similar ? <Check className="mx-auto size-4 text-leaf" /> : <CircleX className="mx-auto size-4 text-[#b91c1c]" />}</td></tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-2 text-xs text-moss">لا نفترض تطابق المنطقتين؛ النقل يُقيَّم بالشروط أعلاه.</p>
              <Button className="mt-3" onClick={() => go(2)} data-testid="share-next-transfer">نقل التجربة</Button>
            </>
          )}
        </div>
      )}

      {step === 2 && (
        <div className="mt-4 text-sm" data-testid="share-step-transfer">
          <p>تُنقل استراتيجية الري ({liters(e.strategy.volume_l)}) من {zoneName(e.source_zone)} إلى {zoneName(offer.target_zone)} كما يظهر في الحديقة.</p>
          <Button className="mt-3" onClick={() => go(3)} data-testid="share-next-test">اختبار التجربة</Button>
        </div>
      )}

      {step === 3 && r && (
        <div className="mt-4 space-y-2 text-sm" data-testid="share-step-test">
          <dl className="grid grid-cols-2 gap-2">
            <dt className="text-moss">الرطوبة الحالية لـ {zoneName(offer.target_zone)}</dt><dd className="num">{pct(r.target_state.pre_vwc)}</dd>
            <dt className="text-moss">الاستجابة المتوقعة (تنبؤ)</dt><dd className="num font-medium">{pct(r.expected_after_vwc)}</dd>
            <dt className="text-moss">المياه المقترحة</dt><dd className="num">{liters(r.volume_l)}</dd>
            <dt className="text-moss">التوصية الحالية للمنطقة</dt><dd>{r.current_recommendation.label}</dd>
            <dt className="text-moss">فرصة ترشيد</dt><dd className="num">{r.potential_saving_l ? `${liters(r.potential_saving_l)} (تقدير)` : "لا توجد فرصة مثبتة"}</dd>
          </dl>
          {!r.target_needs_irrigation && <p className="text-xs text-[#92400e]">ملاحظة: المنطقة المستفيدة لا تحتاج الري حاليًا؛ تُحفظ التجربة للاستخدام عند الحاجة فقط.</p>}
          <ul className="list-disc pr-4 text-[11px] text-moss">{r.limitations.map((l) => <li key={l}>{l}</li>)}</ul>
          <Button onClick={() => go(4)} data-testid="share-next-evaluate">تقييم النتيجة</Button>
        </div>
      )}

      {step === 4 && r && (
        <div className="mt-4 space-y-2 text-sm" data-testid="share-step-evaluate">
          <ul className="space-y-1">
            {r.criteria.map((c) => (
              <li key={c.name} className="flex items-center gap-2 text-xs">{c.pass ? <Check className="size-4 text-leaf" /> : <CircleX className="size-4 text-[#b91c1c]" />}{c.name}</li>
            ))}
          </ul>
          {adopt.isSuccess ? (
            <div className="rounded-lg bg-meadow p-3" data-testid="share-saved">
              <p className="font-bold text-forest">تجربة ناجحة — تم الحفظ إلى ذاكرة النظام.</p>
              <p className="mt-1 inline-block rounded bg-white px-2 py-0.5 text-xs text-leaf-deep">تم التحقق بالمحاكاة</p>
              <p className="mt-2 text-xs text-moss">ستُسترجع هذه التجربة كبديل مرشح عندما تكون رطوبة {zoneName(offer.target_zone)} قريبة من رطوبتها الحالية (±1%)، وتبقى خاضعة لفحوص النموذج والسلامة. لا تعيد تدريب النموذج.</p>
            </div>
          ) : r.passed ? (
            <Button onClick={() => adopt.mutate()} disabled={adopt.isPending} data-testid="share-adopt-button">اعتماد وحفظ في الذاكرة</Button>
          ) : (
            <p className="text-xs font-medium text-[#b91c1c]" data-testid="share-failed">لم تستوفِ التجربة معايير النجاح؛ لن تُحفظ.</p>
          )}
        </div>
      )}
    </section>
  );
}
