import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import LeakPanel from "@/components/LeakPanel";
import WeeklyChart from "@/components/WeeklyChart";
import { apiGet, apiPost } from "@/lib/api";
import { RUN_STATUS, fmtTime, liters, pct, zoneName } from "@/lib/format";
import type { Alert, Report } from "@/lib/types";

const SCEN: [string, string][] = [["no_flow", "مضخة بلا تدفق"], ["disconnect", "انقطاع الجهاز"], ["excess_volume", "استهلاك زائد"], ["abnormal_response", "استجابة غير طبيعية"], ["tds", "تجاوز TDS"]];

export default function Reports() {
  const qc = useQueryClient();
  const [days, setDays] = useState(7);
  const r = useQuery({ queryKey: ["reports", days], queryFn: () => apiGet<Report>(`/reports?days=${days}`) });
  const al = useQuery({ queryKey: ["alerts"], queryFn: () => apiGet<Alert[]>("/alerts") });
  const test = useMutation({ mutationFn: (s: string) => apiPost(`/alerts/test/${s}`), onSuccess: () => { toast("أُنشئ تنبيه اختبار (محاكاة)"); qc.invalidateQueries({ queryKey: ["alerts"] }); qc.invalidateQueries({ queryKey: ["dashboard"] }); } });
  const ack = useMutation({ mutationFn: (k: string) => apiPost(`/alerts/${encodeURIComponent(k)}/ack`), onSuccess: () => qc.invalidateQueries({ queryKey: ["alerts"] }) });
  const d = r.data;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">التقارير والتنبيهات</h1>
        <div className="flex flex-wrap gap-2">
          {[1, 7, 30, 90].map((n) => <Button key={n} size="sm" variant={days === n ? "default" : "outline"} onClick={() => setDays(n)} data-testid={`report-period-${n}`}>{n === 1 ? "اليوم" : `${n} يومًا`}</Button>)}
          <a href={`/api/reports/export.csv?days=${days}`} className="rounded-md border border-line bg-white px-3 py-1.5 text-sm" data-testid="report-export-csv">تصدير CSV</a>
        </div>
      </div>
      {d && (
        <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="report-summary">
          {[["إجمالي الاستهلاك", liters(d.total_l)], ["عمليات الري", String(d.operations)], ["متوسط الكمية", liters(d.avg_volume_l)], ["متوسط المدة", d.avg_duration_min ? `${d.avg_duration_min} دقيقة` : "—"]].map(([l, v]) => (
            <div key={l} className="rounded-xl border border-line bg-white p-4"><div className="text-xs text-moss">{l}</div><div className="num text-xl">{v}</div></div>
          ))}
          <div className="rounded-xl border border-line bg-white p-4 sm:col-span-2">
            <div className="text-xs text-moss">المصدر: محاكاة {liters(d.by_mode.simulation)} · فعلي مقاس {liters(d.by_mode.live)}</div>
            <div className="mt-1 text-xs text-moss">{d.zone_attribution_note}</div>
          </div>
          <div className="rounded-xl border border-line bg-white p-4 sm:col-span-2" data-testid="report-time-in-range">
            <div className="text-xs text-moss">الوقت ضمن نطاق الرطوبة المستهدف (10.5%–15%)</div>
            <div className="num mt-1">{Object.entries(d.time_in_range_pct).map(([z, v]) => `${zoneName(z)}: ${v}%`).join(" · ")}</div>
            <div className="text-[11px] text-moss">{d.time_in_range_basis}</div>
          </div>
          <div className="rounded-xl border border-line bg-water-soft p-4 sm:col-span-2 lg:col-span-4" data-testid="report-savings">
            {d.savings ? <p className="text-sm text-navy">خط الأساس: {liters(d.savings.baseline_l)} · استهلاك ريّان: {liters(d.savings.used_l)} · التوفير: <b className="num">{liters(d.savings.saved_l)}</b> ({d.savings.label}). تأكد أن خط الأساس لنفس المساحة والنبات والفترة.</p>
              : <p className="text-sm text-navy">لم يتم تحديد خط أساس للمقارنة بعد. لا تُعرض نسب توفير.</p>}
          </div>
        </section>
      )}
      <WeeklyChart />
      <LeakPanel />
      <section className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-line bg-white p-4">
          <h2 className="font-bold">المتوقع مقابل المسجل</h2>
          {d?.predicted_vs_measured.length ? (
            <table className="mt-2 w-full text-center text-xs"><thead className="text-moss"><tr><th>المنطقة</th><th>متوقع</th><th>مسجل</th><th>الأساس</th></tr></thead>
              <tbody className="num">{d.predicted_vs_measured.map((p) => <tr key={p.at} className="border-t border-line"><td>{zoneName(p.zone)}</td><td>{pct(p.expected)}</td><td>{pct(p.measured)}</td><td className="font-sans">{p.basis}</td></tr>)}</tbody></table>
          ) : <p className="mt-2 text-sm text-moss">لا توجد عمليات متحقق منها في هذه الفترة.</p>}
          <h2 className="mt-4 font-bold">سجل التأجيل</h2>
          {d?.postponements.length ? <ul className="mt-1 space-y-1 text-xs">{d.postponements.map((p) => <li key={p.id}>{p.text} — <span className="num">{fmtTime(p.at)}</span></li>)}</ul> : <p className="text-sm text-moss">لا يوجد.</p>}
          <h2 className="mt-4 font-bold">أحداث غير طبيعية</h2>
          {d?.abnormal.length ? <ul className="mt-1 space-y-1 text-xs">{d.abnormal.map((a) => <li key={a.id}>{zoneName(a.zone_id)} — {RUN_STATUS[a.status]} — <span className="num">{fmtTime(a.created_at)}</span></li>)}</ul> : <p className="text-sm text-moss">لا يوجد.</p>}
          <p className="mt-3 text-xs text-moss">تجارب محفوظة في الذاكرة: <span className="num">{d?.experiences ?? 0}</span></p>
        </div>
        <div className="rounded-xl border border-line bg-white p-4" data-testid="alerts-list">
          <h2 className="font-bold">التنبيهات</h2>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <span className="text-xs text-moss">سيناريوهات اختبار (محاكاة):</span>
            {SCEN.map(([k, l]) => <Button key={k} size="xs" variant="outline" onClick={() => test.mutate(k)} data-testid={`alert-test-${k}`}>{l}</Button>)}
          </div>
          <ul className="mt-3 space-y-2">
            {al.data?.length === 0 && <li className="text-sm text-moss">لا توجد تنبيهات.</li>}
            {al.data?.map((a) => (
              <li key={a.key} className={`rounded-lg border p-2.5 text-xs ${a.severity === "critical" ? "border-[#fca5a5] bg-[#fef2f2]" : "border-line bg-cream"}`}>
                <div className="flex items-center justify-between gap-2"><b className="text-sm">{a.title}</b><span>{a.severity === "critical" ? "حرج" : "تحذير"} · {a.status === "active" ? "نشط" : "تم الاطلاع"}</span></div>
                <p className="mt-1">{a.target} — {a.explanation}</p><p className="text-moss">الإجراء: {a.action}</p>
                <div className="mt-1 flex items-center justify-between"><span className="num text-moss">{fmtTime(a.time)}</span>
                  {a.status === "active" && <Button size="xs" variant="ghost" onClick={() => ack.mutate(a.key)} data-testid={`alerts-ack-${a.key}`}>تم الاطلاع</Button>}</div>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}
