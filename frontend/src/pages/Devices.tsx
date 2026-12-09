import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { apiGet, apiPost } from "@/lib/api";
import { fmtTime } from "@/lib/format";
import type { Devices as D } from "@/lib/types";

const ST: Record<string, [string, string]> = { connected: ["متصل", "bg-meadow text-forest"], stale: ["قراءة قديمة", "bg-[#fef3c7] text-[#78350f]"], disconnected: ["غير متصل", "bg-[#f3f4f6] text-[#1f2937]"] };
const CAL: Record<string, string> = { not_calibrated: "غير معاير", calibrated: "معاير", "n/a": "—" };

const CONTRACT = `# جميع الطلبات: Header  X-Device-Key: <DEVICE_API_KEY>   (بدون تسجيل دخول متصفح)
POST {BASE}/api/iot/telemetry          كل 30–60 ثانية (وكل 5 ثوانٍ أثناء الري)
{ "device_id":"esp32-01", "soil_a_vwc":0.112, "soil_b_vwc":0.098,   // m³/m³ (0–1)
  "temperature_c":31.5, "humidity_pct":22, "tds_ppm":410,
  "flow_l_min":0.98, "volume_l":12.4,   // لترات تراكمية منذ بدء الأمر الحالي
  "pump_on":true, "command_id":"<id|null>" }
→ 200 {"ok":true,"invalid_fields":[]}   401 مفتاح غير صالح   422 حقول غير صالحة

GET  {BASE}/api/iot/commands/next      استطلاع كل 5 ثوانٍ
→ {"command":{"id":"…","type":"start|stop|emergency_stop","zone_id":"Z01","volume_l":45,
   "max_duration_min":60,"expires_at":"ISO-8601"}} | {"command":null}

POST {BASE}/api/iot/commands/{id}/ack       {"accepted":true,"message":""}
POST {BASE}/api/iot/commands/{id}/complete  {"volume_l":44.8,"duration_s":2710,"reason":"target_reached|max_duration|no_flow|stopped"}

السلامة (مسؤولية البرنامج الثابت): تجاهل الأوامر منتهية الصلاحية، إيقاف المضخة محليًا عند بلوغ
volume_l أو max_duration_min، أو انعدام التدفق 60 ثانية، أو فقد الاتصال بالخادم أكثر من 30 ثانية أثناء الري (watchdog).`;

export default function Devices() {
  const q = useQuery({ queryKey: ["devices"], queryFn: () => apiGet<D>("/devices"), refetchInterval: 10000 });
  const t = useMutation({ mutationFn: () => apiPost<{ ok: boolean; message: string }>("/devices/test"), onSuccess: (r) => (r.ok ? toast.success(r.message) : toast.warning(r.message)) });
  const base = window.location.origin;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">الأجهزة والحساسات</h1>
        <Button onClick={() => t.mutate()} disabled={t.isPending} data-testid="device-test-button">اختبار اتصال الجهاز</Button>
      </div>
      <p className="text-sm text-moss">ESP32 (NodeMCU-32S، 38 منفذ) · آخر اتصال: <span className="num" data-testid="device-last-seen">{q.data?.device_seen ? fmtTime(q.data.device_seen) : "لم يتصل بعد"}</span>
        {" · "}مفتاح الجهاز: {q.data?.key_configured ? "مُعدّ في الخادم" : "غير مُعدّ"}. لا تُستبدل القراءات المفقودة بقيم محاكاة.</p>
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="sensor-list">
        {q.data?.sensors.map((s) => (
          <div key={s.key} className="rounded-xl border border-line bg-white p-4" data-testid={`sensor-${s.key}`}>
            <div className="flex items-center justify-between"><b className="text-sm">{s.key === "flow" ? "حساس التدفق" : s.name}</b><span className={`rounded px-1.5 py-0.5 text-[11px] ${ST[s.status][1]}`}>{ST[s.status][0]}</span></div>
            <div className="num mt-2 text-xl">{s.value == null ? "—" : typeof s.value === "boolean" ? (s.value ? "تعمل" : "متوقفة") : s.value} <span className="text-xs text-moss">{s.unit}</span></div>
            <div className="mt-1 text-[11px] text-moss">آخر تحديث: {s.last_update ? fmtTime(s.last_update) : "لا توجد قراءة"}</div>
            <div className="text-[11px] text-moss">المعايرة: {CAL[s.calibration] ?? s.calibration} · الجودة: {s.quality === "ok" ? "سليمة" : s.quality === "no_data" ? "لا بيانات" : "قراءات غير صالحة مؤخرًا"}</div>
          </div>
        ))}
      </section>
      <section className="rounded-xl border border-line bg-white p-4">
        <h2 className="font-bold">عقد الربط مع فريق العتاد</h2>
        <pre dir="ltr" className="num mt-2 overflow-x-auto whitespace-pre rounded-lg bg-forest p-3 text-left text-[11px] leading-relaxed text-cream" data-testid="iot-contract">{CONTRACT.replaceAll("{BASE}", base)}</pre>
        <p className="mt-2 text-xs text-moss">التوثيق الكامل: docs/IOT_API.md في المستودع. يحصل فريق العتاد على مفتاح الجهاز من مسؤول النظام (متغير DEVICE_API_KEY في الخادم).</p>
      </section>
      <section className="rounded-xl border border-line bg-white p-4 text-xs">
        <h2 className="text-sm font-bold">آخر الأوامر</h2>
        {q.data?.recent_commands.length ? q.data.recent_commands.map((c) => <div key={c.id} className="num mt-1">{c.type} · {c.status} · {fmtTime(c.created_at)}</div>) : <p className="mt-1 text-moss">لا توجد أوامر.</p>}
      </section>
    </div>
  );
}
