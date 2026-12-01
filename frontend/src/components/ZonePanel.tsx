import { useState } from "react";
import { ChevronDown, Info, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { STATUS, liters, pct } from "@/lib/format";
import type { Dashboard, Zone } from "@/lib/types";

interface Props {
  zone: Zone;
  dash: Dashboard;
  onSimulate: () => void;
  onExecute: (volume: number, override: boolean) => void;
  onAcceptDefer: () => void;
  busy: boolean;
}

const ACTION_TONE: Record<string, string> = {
  irrigate_now: "bg-[#fee2e2] text-[#7f1d1d]", defer: "bg-[#fef3c7] text-[#78350f]", no_need: "bg-meadow text-forest",
  monitor: "bg-meadow text-forest", insufficient: "bg-[#f3f4f6] text-[#1f2937]", review: "bg-[#fef3c7] text-[#78350f]",
};

export default function ZonePanel({ zone, dash, onSimulate, onExecute, onAcceptDefer, busy }: Props) {
  const d = zone.decision;
  const st = zone.state;
  const [how, setHow] = useState(false);
  const [details, setDetails] = useState(false);
  const [reviewed, setReviewed] = useState(false);
  const runActive = !!dash.run && ["awaiting_device", "running"].includes(dash.run.status);
  const liveBlocked = dash.mode === "live" && !dash.physical_control_enabled;
  const noIrrigation = ["no_need", "monitor", "insufficient"].includes(d.action);
  const execDisabled = busy || runActive || liveBlocked || noIrrigation || (d.action === "review" && !reviewed);
  const execReason = runActive ? "توجد عملية ري جارية" : liveBlocked ? "التحكم الفعلي معطّل حتى اكتمال اختبارات السلامة" :
    noIrrigation ? "لا حاجة للري وفق التوصية" : d.action === "review" && !reviewed ? "أكّد مراجعة التوصية أولًا" : "";
  const meta = STATUS[d.status];

  return (
    <section className="rounded-xl border border-line bg-white p-5" data-testid="zone-panel" aria-live="polite">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-forest" data-testid="zone-panel-name">{zone.name}</h2>
          <span className="mt-1 inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-medium" style={{ background: meta.soft, color: meta.text }} data-testid="zone-panel-status">
            <span className="size-2 rounded-full" style={{ background: meta.fill }} aria-hidden /> {meta.label}
          </span>
        </div>
        <div className="text-left">
          <div className="text-xs text-moss">الرطوبة الحالية</div>
          <div className="num text-2xl font-medium text-forest" data-testid="zone-panel-moisture">{pct(st?.pre_vwc ?? null)}</div>
        </div>
      </div>

      <div className="mt-4 rounded-lg border border-line p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-moss">التوصية:</span>
          <span className={`rounded-md px-2.5 py-1 text-base font-bold ${ACTION_TONE[d.action]}`} data-testid="zone-recommendation-label">{d.label}</span>
        </div>
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
          <dt className="text-moss">الكمية المقترحة</dt><dd className="num font-medium" data-testid="zone-recommendation-volume">{d.volume_l ? liters(d.volume_l) : "—"}</dd>
          <dt className="text-moss">التوقيت</dt><dd data-testid="zone-recommendation-timing">{d.timing}</dd>
          <dt className="text-moss">النتيجة المتوقعة</dt><dd className="text-xs leading-relaxed">{d.outcome}</dd>
        </dl>
        <p className="mt-3 text-sm leading-relaxed text-forest" data-testid="zone-recommendation-reason"><span className="text-moss">سبب التوصية: </span>{d.reason}</p>
        {d.avoided_l_estimate ? (
          <p className="mt-2 rounded-md bg-water-soft px-2.5 py-1.5 text-xs text-navy" data-testid="zone-avoided">
            فرصة ترشيد تقديرية: {liters(d.avoided_l_estimate)} أقل من الجرعة المرجعية في البيانات (45 لترًا) — تقدير النموذج وليس قياسًا.
          </p>
        ) : null}
        {d.experience_used && (
          <p className="mt-2 text-xs text-leaf-deep" data-testid="zone-experience-used">استُرجعت تجربة سابقة من الذاكرة وأُضيفت كبديل ({liters(d.experience_used.volume_l)}).</p>
        )}
        {[...d.warnings, ...(d.ood.length ? ["مدخلات خارج نطاق تدريب النموذج — التنفيذ التلقائي غير مسموح."] : [])].map((w) => (
          <p key={w} className="mt-2 flex items-start gap-1.5 text-xs text-[#92400e]"><TriangleAlert className="mt-0.5 size-3.5 shrink-0" />{w}</p>
        ))}
        {d.action === "review" && (
          <label className="mt-3 flex items-center gap-2 text-sm" data-testid="zone-review-confirm">
            <Checkbox checked={reviewed} onCheckedChange={(v) => setReviewed(!!v)} /> راجعتُ التوصية وأتحمل قرار التنفيذ
          </label>
        )}
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        <Button variant="outline" onClick={onSimulate} disabled={!st || d.action === "insufficient"} data-testid="zone-simulate-button">محاكاة القرار</Button>
        <Button onClick={() => onExecute(d.volume_l || 45, d.action === "review")} disabled={execDisabled} title={execReason}
          className="bg-water-deep text-white hover:bg-navy" data-testid="zone-execute-button">
          تنفيذ الري{d.volume_l ? ` (${d.volume_l} لتر)` : ""}
        </Button>
        {["defer", "monitor", "no_need"].includes(d.action) && (
          <Button variant="secondary" onClick={onAcceptDefer} disabled={busy} data-testid="zone-accept-defer-button">اعتماد التوصية</Button>
        )}
        <Button variant="ghost" onClick={() => setDetails(!details)} data-testid="zone-details-button">عرض التفاصيل</Button>
      </div>
      {execReason && <p className="mt-2 text-xs text-moss" data-testid="zone-execute-hint">{execReason}</p>}
      {dash.mode === "simulation" && <p className="mt-1 flex items-center gap-1 text-xs text-moss"><Info className="size-3.5" />وضع المحاكاة: التنفيذ لا يرسل أي أمر للمضخة.</p>}

      {details && st && (
        <dl className="mt-4 grid grid-cols-2 gap-2 rounded-lg bg-cream p-3 text-xs" data-testid="zone-details">
          <dt className="text-moss">مصدر البيانات</dt><dd>{st.source === "replay" ? "إعادة تشغيل بيانات محاكاة تاريخية" : "حساس حي"}</dd>
          <dt className="text-moss">وقت القراءة</dt><dd className="num">{new Date(st.issued_at).toLocaleString("ar")}</dd>
          <dt className="text-moss">معدل التغير بالساعة</dt><dd className="num">{st.trend_vwc_h == null ? "—" : `${(st.trend_vwc_h * 100).toFixed(2)}%`}</dd>
          <dt className="text-moss">منذ آخر ري</dt><dd className="num">{st.hours_since_irrigation == null ? "غير معروف" : `${st.hours_since_irrigation.toFixed(1)} ساعة`}</dd>
          <dt className="text-moss">التبخر-نتح 12 ساعة</dt><dd className="num">{st.forecast_et0_12h_mm == null ? "—" : `${st.forecast_et0_12h_mm.toFixed(1)} mm`}</dd>
          <dt className="text-moss">الساعات حتى الاحتياج</dt><dd className="num">{d.hours_until_need ?? "—"}</dd>
          {st.decision_id && (<><dt className="text-moss">معرّف السجل</dt><dd className="num">{st.decision_id}</dd></>)}
        </dl>
      )}

      <button type="button" onClick={() => setHow(!how)} className="mt-4 flex w-full items-center justify-between border-t border-line pt-3 text-sm font-medium text-leaf-deep"
        data-testid="zone-how-decided-toggle" aria-expanded={how}>
        كيف اتخذ ريّان هذا القرار؟ <ChevronDown className={`size-4 transition-transform duration-200 ${how ? "rotate-180" : ""}`} />
      </button>
      {how && (
        <div className="mt-3 space-y-3 text-xs leading-relaxed text-forest" data-testid="zone-how-decided">
          <ol className="list-decimal space-y-1 pr-4">
            <li><b>التنبؤ:</b> النموذج (RandomForest) يتنبأ فقط بتغير الرطوبة بعد الري خلال ~{Math.round(d.horizon_min)} دقيقة.</li>
            <li><b>منطق القرار:</b> حد الاحتياج {pct(d.thresholds.trigger_vwc)}، الهدف {pct(d.thresholds.target_vwc)}، الحد الأدنى للتأجيل الآمن {pct(d.thresholds.min_vwc)}.</li>
            <li><b>الترشيد:</b> نختار أطول تأجيل آمن ثم أقل كمية تعيد الرطوبة بين حد الاحتياج والسعة الحقلية {pct(d.thresholds.field_capacity_vwc)}.</li>
            <li><b>السلامة:</b> أي مدخل خارج نطاق التدريب يمنع القرار التلقائي ويطلب المراجعة.</li>
          </ol>
          {d.alternatives.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-center" data-testid="zone-alternatives-table">
                <thead className="text-moss"><tr><th className="p-1">التأجيل</th><th>الكمية</th><th>قبل الري</th><th>بعد الري (تنبؤ)</th><th>آمن</th><th>كافٍ</th><th>مدعوم</th></tr></thead>
                <tbody className="num">
                  {d.alternatives.map((a) => (
                    <tr key={`${a.delay_h}-${a.volume_l}`} className={a.delay_h === d.delay_h && a.volume_l === d.volume_l ? "bg-meadow font-medium" : ""}>
                      <td className="p-1">{a.delay_h} س</td><td>{a.volume_l} ل</td><td>{pct(a.before_vwc)}</td><td>{pct(a.after_vwc)}</td>
                      <td>{a.safe ? "✓" : "✗"}</td><td>{a.adequate ? "✓" : "✗"}</td><td>{a.supported ? "✓" : "✗"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="text-moss">لم يُستدعَ النموذج: القرار مبني على حدود الرطوبة فقط.</p>}
          {d.ood.length > 0 && <p className="text-[#92400e]">خارج النطاق: {d.ood.map((o) => `${o.feature}=${o.value} (${o.min}–${o.max})`).join("، ")}</p>}
        </div>
      )}
    </section>
  );
}
