import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import { apiGet } from "@/lib/api";
import { liters, pct, zoneName } from "@/lib/format";
import type { Experience } from "@/lib/types";

const VER: Record<string, string> = { simulation: "تم التحقق بالمحاكاة", field: "تم التحقق ميدانيًا", simulation_pending_field: "محاكاة — بانتظار تحقق ميداني" };

function Card({ e }: { e: Experience }) {
  const [open, setOpen] = useState(false);
  return (
    <article className="rounded-xl border border-line bg-white p-4" data-testid={`memory-item-${e.id}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold">{zoneName(e.source_zone)} ← {zoneName(e.beneficiary_zone)}</h3>
        <span className={`rounded-md px-2 py-0.5 text-xs ${e.verification === "field" ? "bg-meadow text-forest" : "bg-water-soft text-navy"}`} data-testid="memory-verification">{VER[e.verification] ?? e.verification}</span>
      </div>
      <p className="mt-2 text-sm">ري {liters(e.strategy.volume_l)} ({e.strategy.duration_min} دقيقة) عند رطوبة {pct(e.initial_vwc)} ← رطوبة بعد الري {pct(e.after_vwc)}{e.after_24h_vwc != null && `، وبعد 24 ساعة ${pct(e.after_24h_vwc)}`}.</p>
      <p className="mt-1 text-xs text-moss">الظروف: تبخر-نتح 12 ساعة <bdi className="num">{e.conditions.et0_12h_mm} mm</bdi> · أمطار <bdi className="num">{e.conditions.rain_3h_mm} mm</bdi> · التاريخ <bdi>{new Date(e.date).toLocaleDateString("ar")}</bdi></p>
      <p className="mt-1 text-xs">{e.suitable ? "مناسبة للاستخدام المستقبلي كبديل مرشح (عند تقارب الرطوبة ±1%)" : "غير مناسبة لإعادة الاستخدام"}</p>
      <button type="button" className="mt-2 flex items-center gap-1 text-xs text-leaf-deep" onClick={() => setOpen(!open)} data-testid="memory-details-toggle">
        التفاصيل التقنية <ChevronDown className={`size-3.5 transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="mt-2 space-y-1 rounded-lg bg-cream p-2 text-[11px]">
          <div>المعرّف: <span className="num">{e.id}</span></div>
          {e.decision_id && <div>سجل البيانات: <span className="num">{e.decision_id}</span></div>}
          {e.derived_from && <div>مشتقة من: <span className="num">{e.derived_from}</span></div>}
          <div>الأساس: {e.basis}</div>
          {e.evaluation?.criteria.map((c) => <div key={c.name}>{c.pass ? "✓" : "✗"} {c.name}</div>)}
        </div>
      )}
    </article>
  );
}

export default function Memory() {
  const q = useQuery({ queryKey: ["memory"], queryFn: () => apiGet<Experience[]>("/memory") });
  const sim = q.data?.filter((e) => e.verification !== "field") ?? [];
  const field = q.data?.filter((e) => e.verification === "field") ?? [];
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">ذاكرة النظام</h1>
        <p className="mt-1 text-sm text-moss">تجارب الري الناجحة المحفوظة. تُسترجع كبدائل مرشحة في طبقة القرار عند تشابه الرطوبة، ولا تعيد تدريب النموذج. التجارب المحاكاة منفصلة عن المتحقق منها ميدانيًا.</p>
      </div>
      <section>
        <h2 className="mb-2 text-base font-bold">متحقق منها ميدانيًا ({field.length})</h2>
        {field.length ? <div className="grid gap-3 md:grid-cols-2">{field.map((e) => <Card key={e.id} e={e} />)}</div> : <p className="text-sm text-moss" data-testid="memory-field-empty">لا توجد تجارب متحقق منها ميدانيًا بعد (يتطلب تشغيلًا فعليًا وقياسات).</p>}
      </section>
      <section>
        <h2 className="mb-2 text-base font-bold">متحقق منها بالمحاكاة ({sim.length})</h2>
        {q.isError && <p className="text-sm text-moss">تعذر تحميل الذاكرة.</p>}
        <div className="grid gap-3 md:grid-cols-2" data-testid="memory-sim-list">{sim.map((e) => <Card key={e.id} e={e} />)}</div>
      </section>
    </div>
  );
}
