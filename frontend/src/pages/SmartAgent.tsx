import { useQuery } from "@tanstack/react-query";
import { Activity, BrainCircuit, Droplets, ShieldCheck } from "lucide-react";
import { apiGet } from "@/lib/api";
import type { Dashboard } from "@/lib/types";

const ACTIONS: Record<string, string> = {
  irrigate_now: "يوصي بالري الآن",
  defer: "يوصي بتأجيل الري",
  no_need: "لا حاجة للري",
  monitor: "يوصي بالمراقبة",
  insufficient: "لا توجد بيانات كافية",
  review: "يحتاج إلى مراجعة قبل الري",
};

export default function SmartAgent() {
  const q = useQuery({ queryKey: ["dashboard"], queryFn: () => apiGet<Dashboard>("/dashboard"), refetchInterval: 15000 });
  const d = q.data;
  const running = d?.run && ["awaiting_device", "running", "awaiting_verification"].includes(d.run.status);
  return (
    <div className="space-y-5" data-testid="smart-agent-page">
      <header className="rounded-3xl bg-forest p-6 text-cream sm:p-8">
        <div className="flex items-center gap-3"><BrainCircuit className="size-9 text-water-soft" />
          <div><p className="text-sm text-water-soft">ريّان | إدارة الري</p><h1 className="text-3xl font-bold">العامل الذكي</h1></div>
        </div>
        <p className="mt-4 max-w-2xl leading-8 text-cream/85">يراجع قراءات التربة والطقس وتوصيات النموذج لتحديد احتياج المناطق للماء. يوضح قراره ويتابع حالة التنفيذ والتدفق، مع مراعاة قيود السلامة.</p>
      </header>
      {q.isError && <p role="alert" className="rounded-xl bg-white p-4">تعذر الاتصال بالخادم. لا يمكن اتخاذ قرار ري دون بيانات.</p>}
      {!d && !q.isError && <p>جارٍ تحميل قرارات الري…</p>}
      {d && <>
        <div className="grid gap-4 md:grid-cols-3">
          <article className="rounded-2xl border border-line bg-white p-5"><Activity className="mb-3 size-6 text-leaf-deep" /><p className="text-xs text-moss">وضع العامل الذكي</p><b className="mt-2 block">{d.mode === "simulation" ? "تحليل ومحاكاة" : "مراقبة التشغيل الفعلي"}</b></article>
          <article className="rounded-2xl border border-line bg-white p-5"><Droplets className="mb-3 size-6 text-water-deep" /><p className="text-xs text-moss">حالة عملية الري</p><b className="mt-2 block">{running ? "عملية ري قيد المتابعة" : "لا توجد عملية ري جارية"}</b></article>
          <article className="rounded-2xl border border-line bg-white p-5"><ShieldCheck className="mb-3 size-6 text-leaf-deep" /><p className="text-xs text-moss">سلامة التحكم</p><b className="mt-2 block">{d.mode === "simulation" ? "لا تُرسل أوامر إلى المضخة" : d.physical_control_enabled ? "التحكم الفعلي مفعّل بشروط النظام" : "التحكم الفعلي معطّل"}</b></article>
        </div>
        <h2 className="text-xl font-bold">قرارات العامل الذكي للمناطق</h2>
        <div className="grid gap-4 lg:grid-cols-2">
          {d.zones.map((z) => <article key={z.id} className="rounded-2xl border border-line bg-white p-5">
            <div className="flex flex-wrap items-start justify-between gap-2"><h3 className="text-lg font-bold">{z.name}</h3><span className="rounded-full bg-meadow px-3 py-1 text-sm font-semibold text-forest">{ACTIONS[z.decision?.action] ?? "البيانات غير متاحة"}</span></div>
            <p className="mt-3 text-sm leading-7 text-moss">{z.decision?.reason || "لا يتوفر تفسير للقرار حاليًا."}</p>
            <div className="mt-4 flex flex-wrap gap-3 text-sm">
              <span className="rounded-lg bg-meadow px-3 py-2">الكمية الموصى بها: <b>{z.decision?.volume_l ?? 0} لتر</b></span>
              <span className="rounded-lg bg-meadow px-3 py-2">التوقيت: <b>{z.decision?.timing || "غير محدد"}</b></span>
            </div>
            {(z.decision?.warnings?.length ?? 0) > 0 && <p className="mt-3 text-xs text-amber-800">تنبيه: {z.decision.warnings.join("، ")}</p>}
          </article>)}
        </div>
        <section className="rounded-2xl border border-line bg-white p-5">
          <h2 className="font-bold">المتابعة والتحقق</h2>
          <p className="mt-2 text-sm leading-7 text-moss">{d.run ? `آخر عملية: ${d.run.status} — التدفق ${d.run.flow_l_min_measured == null ? "لم يُقَس" : `${d.run.flow_l_min_measured} لتر/دقيقة`}. ${d.run.mode === "simulation" ? "النتائج محاكاة وليست قياسات حقيقية." : "يُتحقق من القراءات عبر حساس التدفق عند اتصال الجهاز."}` : "لا توجد عملية نشطة. يمكن مراجعة قرارات المناطق وتنفيذ المحاكاة من لوحة التشغيل."}</p>
          <p className="mt-2 text-xs text-moss">العامل الذكي حاليًا يعرض قرارات النظام ويتابعها. لا يبدأ الري وحده دون اعتماد آلية تشغيل آلي آمنة واختبارها.</p>
        </section>
      </>}
    </div>
  );
}
