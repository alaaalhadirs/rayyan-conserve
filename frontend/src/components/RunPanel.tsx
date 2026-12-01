import { OctagonX, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RUN_STATUS, fmtDur, liters, pct, zoneName } from "@/lib/format";
import type { Run } from "@/lib/types";

interface Props { run: Run; currentVwc: number | null; onStop: () => void; onEmergency: () => void; busy: boolean }

const TONE: Record<string, string> = {
  running: "bg-water-soft text-navy", awaiting_device: "bg-[#fef3c7] text-[#78350f]", awaiting_verification: "bg-[#fef3c7] text-[#78350f]",
  verified: "bg-meadow text-forest", completed: "bg-meadow text-forest", failed: "bg-[#fee2e2] text-[#7f1d1d]",
  emergency_stopped: "bg-[#fee2e2] text-[#7f1d1d]", stopped: "bg-[#f3f4f6] text-[#1f2937]",
};

export default function RunPanel({ run, currentVwc, onStop, onEmergency, busy }: Props) {
  const sim = run.mode === "simulation";
  const active = ["awaiting_device", "running"].includes(run.status);
  const delivered = run.delivered_l || 0;
  const remaining = Math.max(run.target_l - delivered, 0);
  const progress = Math.min(100, (delivered / run.target_l) * 100);
  const flow = sim ? run.flow_l_min : run.flow_l_min_measured ?? null;
  const validFlow = flow != null && flow > 0.05;
  const remMin = validFlow ? remaining / flow : NaN;
  const v = run.verification;

  return (
    <section className="rounded-xl border border-line bg-white p-5" data-testid="run-panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-bold text-forest">
          {active ? "الري قيد التنفيذ" : "آخر عملية ري"} — {run.shared_pump && !sim ? "النظام (مضخة مشتركة)" : zoneName(run.zone_id)}
        </h3>
        <span className={`rounded-md px-2 py-0.5 text-xs font-medium ${TONE[run.status] ?? ""}`} data-testid="run-status">{RUN_STATUS[run.status] ?? run.status}{sim ? " · محاكاة" : ""}</span>
      </div>
      <div className="mt-4 h-3 w-full overflow-hidden rounded-full bg-water-soft" role="progressbar" aria-valuenow={Math.round(progress)} aria-valuemin={0} aria-valuemax={100}>
        <div className="h-full rounded-full bg-water-deep" style={{ width: `${progress}%`, transition: "width 0.8s ease" }} data-testid="run-progress-bar" />
      </div>
      <p className="mt-1 text-xs text-moss">
        نسبة الإنجاز <span className="num font-medium text-forest" data-testid="run-progress-pct">{progress.toFixed(0)}%</span> —
        {sim ? " محسوبة من تدفق محاكى (ليس قياسًا)" : " محسوبة من حجم الماء المقاس من حساس التدفق"}
      </p>
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3">
        <div><dt className="text-xs text-moss">المياه المستهدفة</dt><dd className="num font-medium" data-testid="run-target">{liters(run.target_l)}</dd></div>
        <div><dt className="text-xs text-moss">{sim ? "المياه المضخوخة (محاكاة)" : "المياه المضخوخة (مقاسة)"}</dt><dd className="num font-medium" data-testid="run-delivered">{liters(delivered)}</dd></div>
        <div><dt className="text-xs text-moss">المتبقي</dt><dd className="num font-medium" data-testid="run-remaining">{liters(remaining)}</dd></div>
        <div><dt className="text-xs text-moss">الوقت المتبقي — تقديري</dt><dd className="num font-medium" data-testid="run-remaining-time">{active ? (validFlow ? fmtDur(remMin) + (sim ? " (زمن محاكاة)" : "") : "غير متاح — لا يوجد تدفق صالح") : "—"}</dd></div>
        <div><dt className="text-xs text-moss">معدل التدفق</dt><dd className="num font-medium" data-testid="run-flow">{flow == null ? "غير متاح" : `${flow.toFixed(2)} L/min`}</dd></div>
        <div><dt className="text-xs text-moss">الرطوبة الحالية</dt><dd className="num font-medium">{pct(currentVwc)}</dd></div>
        {sim && run.sim_elapsed_min != null && <div><dt className="text-xs text-moss">الزمن المنقضي (محاكاة ×{run.sim_speed})</dt><dd className="num font-medium">{fmtDur(run.sim_elapsed_min)}</dd></div>}
      </dl>
      {run.no_flow && <p className="mt-2 text-xs font-medium text-[#b91c1c]">المضخة تعمل دون تدفق — افحص الخط.</p>}
      {run.failure && <p className="mt-2 text-xs font-medium text-[#b91c1c]">{run.failure}</p>}
      {active && (
        <div className="mt-4 flex gap-2">
          <Button variant="outline" onClick={onStop} disabled={busy} data-testid="run-stop-button"><Square className="size-4" />إيقاف الري</Button>
          <Button variant="destructive" onClick={onEmergency} disabled={busy} data-testid="run-emergency-button"><OctagonX className="size-4" />إيقاف طارئ</Button>
        </div>
      )}
      {!active && (
        <div className="mt-4 rounded-lg bg-cream p-3 text-sm" data-testid="run-summary">
          <p className="font-medium text-forest">ملخص العملية</p>
          <p className="mt-1 text-xs text-moss">المدة: <span className="num">{run.duration_min ? fmtDur(run.duration_min) : "—"}</span> · الحالة: {RUN_STATUS[run.status] ?? run.status}</p>
          {run.status === "awaiting_verification" && (
            <p className="mt-1 text-xs" data-testid="run-awaiting-verification">بانتظار التحقق من نتائج الري.
              {run.verify_due_in_sim_min != null && <> موعد التحقق بعد <span className="num">{fmtDur(run.verify_due_in_sim_min)}</span> (زمن محاكاة).</>}
              {run.verify_due_at && <> موعد التحقق: <span className="num">{new Date(run.verify_due_at).toLocaleTimeString("ar")}</span></>}
            </p>
          )}
          {v && (
            <div className="mt-2 grid grid-cols-2 gap-2 text-xs" data-testid="run-verification">
              <div>الرطوبة المتوقعة: <span className="num">{pct(run.expected_after_vwc)}</span></div>
              <div>الرطوبة المسجلة: <span className="num">{pct(v.measured_after_vwc)}</span></div>
              <div>المياه المتوقعة / الفعلية: <span className="num">{run.target_l} / {delivered.toFixed(1)} ل</span></div>
              <div>خطأ التنبؤ: <span className="num">{v.error == null ? "—" : `${(v.error * 100).toFixed(2)}%`}</span></div>
              <div className="col-span-2 text-moss">{v.status === "verified_simulation" ? "تم التحقق بالمحاكاة" : v.status === "verified_field" ? "تم التحقق ميدانيًا" : "تعذر التحقق"} — {v.basis}</div>
              {v.evaluation && <div className="col-span-2 font-medium">{v.evaluation.passed ? "النتيجة ضمن معايير النجاح" : "النتيجة لم تستوفِ معايير النجاح"}</div>}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
