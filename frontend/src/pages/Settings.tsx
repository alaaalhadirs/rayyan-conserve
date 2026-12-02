import { useEffect, useState, type ChangeEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ApiError, apiGet, apiPost, apiPut } from "@/lib/api";
import { fmtTime } from "@/lib/format";
import type { ImportPreview, ImportRecord, Inventory, Settings as S } from "@/lib/types";

const err = (e: unknown) => (e instanceof ApiError ? String((e.body as { detail?: string })?.detail ?? "خطأ") : "خطأ في الاتصال");

function Box({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return <section id={id} className="rounded-xl border border-line bg-white p-5" data-testid={`settings-${id}`}><h2 className="mb-3 text-base font-bold">{title}</h2>{children}</section>;
}

async function upload<T>(path: string, form: FormData): Promise<T> {
  const r = await fetch(`/api${path}`, { method: "POST", body: form }); // multipart upload: api.ts helpers send JSON only
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(r.status, body);
  return body as T;
}

export default function Settings() {
  const qc = useQueryClient();
  const s = useQuery({ queryKey: ["settings"], queryFn: () => apiGet<S>("/settings") });
  const inv = useQuery({ queryKey: ["inventory"], queryFn: () => apiGet<Inventory>("/data/inventory") });
  const imps = useQuery({ queryKey: ["imports"], queryFn: () => apiGet<ImportRecord[]>("/data/imports") });
  const [pin, setPin] = useState("");
  const [form, setForm] = useState<Partial<S>>({});
  const [safetyOk, setSafetyOk] = useState(false);
  const [newPin, setNewPin] = useState("");
  const [baseL, setBaseL] = useState("");
  const [baseNote, setBaseNote] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [prev, setPrev] = useState<ImportPreview | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [cls, setCls] = useState("historical_measured");
  const [zone, setZone] = useState("");
  useEffect(() => { if (s.data) setForm(s.data); }, [s.data]);
  const inval = () => { qc.invalidateQueries({ queryKey: ["settings"] }); qc.invalidateQueries({ queryKey: ["dashboard"] }); };

  const save = useMutation({
    mutationFn: () => apiPut<S>("/settings", { pin, daily_budget_l: form.daily_budget_l, max_duration_min: form.max_duration_min, max_volume_l: form.max_volume_l,
      command_expiry_s: form.command_expiry_s, sim_speed: form.sim_speed, tds_threshold_ppm: form.tds_threshold_ppm, pump_power_w: form.pump_power_w, leak_flow_factor: form.leak_flow_factor, overvolume_factor: form.overvolume_factor, physical_control_enabled: form.physical_control_enabled,
      independent_valves: form.independent_valves, calibration: form.calibration, firmware_safety_confirmed: safetyOk, new_pin: newPin || null }),
    onSuccess: () => { toast.success("تم حفظ الإعدادات"); setNewPin(""); inval(); }, onError: (e) => toast.error(err(e)),
  });
  const mode = useMutation({ mutationFn: (m: string) => apiPost("/settings/mode", { mode: m, pin }), onSuccess: () => { toast.success("تم تغيير الوضع"); inval(); }, onError: (e) => toast.error(err(e)) });
  const baseline = useMutation({
    mutationFn: (clear: boolean) => apiPost("/settings/baseline", { pin, liters_per_day: clear ? null : Number(baseL), source: "configured", note: baseNote, clear }),
    onSuccess: () => { toast.success("تم تحديث خط الأساس"); inval(); }, onError: (e) => toast.error(err(e)),
  });
  const preview = useMutation({
    mutationFn: () => { const f = new FormData(); f.append("file", file as File); return upload<ImportPreview>("/data/preview", f); },
    onSuccess: (p) => { setPrev(p); setMapping(p.suggested_mapping); }, onError: (e) => toast.error(err(e)),
  });
  const doImport = useMutation({
    mutationFn: () => { const f = new FormData(); f.append("file", file as File); f.append("mapping", JSON.stringify(mapping)); f.append("classification", cls); f.append("zone", zone); return upload<ImportRecord>("/data/import", f); },
    onSuccess: (r) => { toast.success(`تم استيراد ${r.imported} سجل (تخطي ${r.skipped_duplicates} مكرر)`); setPrev(null); setFile(null); qc.invalidateQueries({ queryKey: ["imports"] }); },
    onError: (e) => toast.error(err(e)),
  });
  const num = (k: keyof S) => ({ value: (form[k] as number | null | undefined) ?? "", onChange: (e: ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value === "" ? null : Number(e.target.value) }) });
  const d = s.data;

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">الإعدادات</h1>
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-white p-4">
        <Label htmlFor="pin">رمز التشغيل (مطلوب لحفظ أي تغيير)</Label>
        <Input id="pin" type="password" inputMode="numeric" className="num w-36" value={pin} onChange={(e) => setPin(e.target.value)} data-testid="settings-pin-input" />
      </div>

      <Box id="general" title="الوضع العام">
        <p className="text-sm">الوضع الحالي: <b data-testid="settings-current-mode">{d?.mode === "live" ? "تشغيل فعلي" : "محاكاة"}</b></p>
        <div className="mt-2 flex gap-2">
          <Button variant="outline" disabled={!pin || d?.mode === "simulation"} onClick={() => mode.mutate("simulation")} data-testid="settings-mode-simulation">التبديل إلى المحاكاة</Button>
          <Button variant="outline" disabled={!pin || d?.mode === "live"} onClick={() => mode.mutate("live")} data-testid="settings-mode-live">التبديل إلى التشغيل الفعلي</Button>
        </div>
        <p className="mt-2 text-xs text-moss">في التشغيل الفعلي تُستخدم قراءات الحساسات الحية فقط. أوامر المضخة تبقى معطلة حتى تفعيل التحكم الفعلي أدناه.</p>
      </Box>

      <Box id="budget" title="ميزانية المياه وحدود السلامة">
        <div className="grid gap-3 sm:grid-cols-3">
          <div><Label>الميزانية اليومية (لتر) — مضبوطة وليست قياس خزان</Label><Input type="number" {...num("daily_budget_l")} data-testid="settings-budget" /></div>
          <div><Label>أقصى كمية لكل عملية (لتر)</Label><Input type="number" {...num("max_volume_l")} data-testid="settings-max-volume" /></div>
          <div><Label>أقصى مدة ري (دقيقة)</Label><Input type="number" {...num("max_duration_min")} /></div>
          <div><Label>صلاحية الأمر (ثانية)</Label><Input type="number" {...num("command_expiry_s")} /></div>
          <div><Label>سرعة المحاكاة (×)</Label><Input type="number" {...num("sim_speed")} /></div>
          <div><Label>حد TDS للتنبيه (ppm) — يحدده المختص</Label><Input type="number" {...num("tds_threshold_ppm")} /></div>
          <div><Label>قدرة المضخة الاسمية (واط) — لتقدير الكهرباء</Label><Input type="number" {...num("pump_power_w")} data-testid="settings-pump-power" /></div>
          <div><Label>حد التدفق غير الطبيعي (× التدفق المعتاد 1 L/min)</Label><Input type="number" step="0.1" {...num("leak_flow_factor")} data-testid="settings-leak-flow-factor" /></div>
          <div><Label>حد الاستهلاك الزائد (× الكمية المطلوبة)</Label><Input type="number" step="0.05" {...num("overvolume_factor")} data-testid="settings-overvolume-factor" /></div>
        </div>
        <div className="mt-4 space-y-2 rounded-lg bg-[#fef3c7] p-3 text-sm text-[#78350f]">
          <label className="flex items-center gap-2"><Checkbox checked={!!form.physical_control_enabled} onCheckedChange={(v) => setForm({ ...form, physical_control_enabled: !!v })} data-testid="settings-physical-toggle" /> تفعيل التحكم الفعلي بالمضخة (يدوي فقط، بتأكيد الرمز)</label>
          {form.physical_control_enabled && !d?.physical_control_enabled && (
            <label className="flex items-center gap-2"><Checkbox checked={safetyOk} onCheckedChange={(v) => setSafetyOk(!!v)} data-testid="settings-safety-confirm" /> أؤكد اكتمال اختبارات السلامة المحلية (watchdog، إيقاف عند الحد الأقصى، اختبار فيزيائي)</label>
          )}
          <label className="flex items-center gap-2"><Checkbox checked={!!form.independent_valves} onCheckedChange={(v) => setForm({ ...form, independent_valves: !!v })} /> توجد صمامات مستقلة مثبتة لكل منطقة</label>
          <p className="text-xs">الري التلقائي غير متاح. الإيقاف الطارئ من الويب لا يغني عن وسائل الأمان المحلية.</p>
        </div>
      </Box>

      <Box id="calibration" title="معايرة الحساسات">
        <div className="grid gap-3 sm:grid-cols-5">
          {Object.entries(form.calibration ?? {}).map(([k, v]) => (
            <div key={k}><Label>{{ soil_a: "رطوبة A", soil_b: "رطوبة B", flow: "التدفق", tds: "TDS", dht: "حرارة/رطوبة" }[k] ?? k}</Label>
              <Select value={v} onValueChange={(nv: string) => setForm({ ...form, calibration: { ...form.calibration, [k]: nv } })}>
                <SelectTrigger data-testid={`settings-cal-${k}`}><SelectValue>{(x) => (x === "calibrated" ? "معاير" : "غير معاير")}</SelectValue></SelectTrigger>
                <SelectContent><SelectItem value="not_calibrated">غير معاير</SelectItem><SelectItem value="calibrated">معاير</SelectItem></SelectContent>
              </Select></div>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <div><Label>رمز تشغيل جديد (اختياري)</Label><Input type="password" className="num w-40" value={newPin} onChange={(e) => setNewPin(e.target.value)} data-testid="settings-new-pin" /></div>
          <Button onClick={() => save.mutate()} disabled={!pin || save.isPending} data-testid="settings-save-button">حفظ الإعدادات</Button>
        </div>
      </Box>

      <Box id="baseline" title="خط أساس ترشيد المياه">
        {d?.baseline ? <p className="text-sm" data-testid="settings-baseline-current">الحالي: <b className="num">{d.baseline.liters_per_day} لتر/يوم</b> ({d.baseline.note || "بدون ملاحظة"}) — منذ {fmtTime(d.baseline.set_at)}</p>
          : <p className="text-sm text-moss" data-testid="settings-baseline-none">لم يتم تحديد خط أساس للمقارنة بعد.</p>}
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <div><Label>استهلاك الري التقليدي اليومي (لتر/يوم)</Label><Input type="number" className="w-44" value={baseL} onChange={(e) => setBaseL(e.target.value)} data-testid="settings-baseline-input" /></div>
          <div className="min-w-64 flex-1"><Label>مصدر القيمة (نفس المساحة والنبات والفترة)</Label><Input value={baseNote} onChange={(e) => setBaseNote(e.target.value)} placeholder="مثال: عداد المياه، يونيو 2025، المنطقتان" data-testid="settings-baseline-note" /></div>
          <Button disabled={!pin || !baseL} onClick={() => baseline.mutate(false)} data-testid="settings-baseline-save">حفظ خط الأساس</Button>
          {d?.baseline && <Button variant="ghost" disabled={!pin} onClick={() => baseline.mutate(true)} data-testid="settings-baseline-clear">إزالة</Button>}
        </div>
        <p className="mt-2 text-xs text-moss">يُحسب التوفير = خط الأساس − استهلاك ريّان، ويُوسم كمحاكى أو مقاس حسب الوضع. يمكن استيراد بيانات خط أساس عبر «إدارة البيانات» بتصنيف «بيانات خط أساس».</p>
      </Box>

      <Box id="zones" title="مناطق الري وحدود النموذج">
        <div className="grid gap-3 sm:grid-cols-2">
          {Object.entries(d?.zones ?? {}).map(([k, z]) => (
            <div key={k} className="rounded-lg bg-cream p-3 text-sm"><b>{z.name}</b><div className="text-xs text-moss">{z.plant} · {z.area_m2} م² · عمق جذور {z.root_depth_m} م</div></div>
          ))}
        </div>
        <p className="mt-2 text-xs text-moss">يمكن للنظام إدارة مناطق إضافية مستقبلًا، لكن النموذج الحالي صالح فقط للبرمودا بمساحة 5 م² وعمق 0.25 م. قابلية توسع النظام لا تعني تعميم النموذج.</p>
      </Box>

      <Box id="data" title="إدارة البيانات">
        <h3 className="text-sm font-bold">جرد البيانات الحالية</h3>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-xs" data-testid="inventory-table">
            <thead className="text-moss"><tr><th className="p-1 text-right">الجدول</th><th>السجلات</th><th>المتغيرات</th><th className="text-right">التصنيف</th><th className="text-right">الاستخدام</th><th className="text-right">القيود</th></tr></thead>
            <tbody>{inv.data?.datasets.map((x) => (
              <tr key={x.name} className="border-t border-line"><td className="num p-1">{x.name}</td><td className="num text-center">{x.records}</td><td className="num text-center">{x.variables}</td><td>{x.classification}</td><td>{x.intended_use}</td><td className="text-moss">{x.limitations ?? ""}</td></tr>
            ))}</tbody>
          </table>
        </div>
        <h3 className="mt-5 text-sm font-bold">استيراد ملف (CSV / Excel)</h3>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Input type="file" accept=".csv,.xlsx,.xls" className="w-72" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setPrev(null); }} data-testid="import-file-input" />
          <Button variant="outline" disabled={!file || preview.isPending} onClick={() => preview.mutate()} data-testid="import-preview-button">معاينة</Button>
        </div>
        {prev && (
          <div className="mt-3 space-y-3 rounded-lg bg-cream p-3 text-xs" data-testid="import-preview">
            <p>{prev.filename} — <span className="num">{prev.rows}</span> صف · مكرر داخل الملف: <span className="num">{prev.duplicates_in_file}</span></p>
            {prev.unit_note && <p className="text-water-deep">{prev.unit_note}</p>}
            {prev.issues.map((i) => <p key={i} className="text-[#b91c1c]">{i}</p>)}
            <div className="grid gap-2 sm:grid-cols-4">
              {Object.entries(prev.fields).map(([f, label]) => (
                <div key={f}><Label className="text-xs">{label}</Label>
                  <select className="w-full rounded-md border border-line bg-white p-1.5" value={mapping[f] ?? ""} onChange={(e) => setMapping((m) => { const n = { ...m }; if (e.target.value) n[f] = e.target.value; else delete n[f]; return n; })} data-testid={`import-map-${f}`}>
                    <option value="">— غير مستخدم —</option>{prev.columns.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select></div>
              ))}
            </div>
            <div className="flex flex-wrap gap-3">
              <div><Label className="text-xs">تصنيف المصدر</Label>
                <select className="rounded-md border border-line bg-white p-1.5" value={cls} onChange={(e) => setCls(e.target.value)} data-testid="import-class">{Object.entries(prev.classes).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
              <div><Label className="text-xs">ربط بمنطقة (اختياري)</Label>
                <select className="rounded-md border border-line bg-white p-1.5" value={zone} onChange={(e) => setZone(e.target.value)} data-testid="import-zone"><option value="">من الملف</option><option value="Z01">المنطقة A</option><option value="Z02">المنطقة B</option></select></div>
            </div>
            <div className="overflow-x-auto"><table className="num w-full"><thead><tr>{prev.columns.map((c) => <th key={c} className="p-1">{c}</th>)}</tr></thead>
              <tbody>{prev.sample.map((r, i) => <tr key={i} className="border-t border-line">{prev.columns.map((c) => <td key={c} className="p-1">{r[c]}</td>)}</tr>)}</tbody></table></div>
            <p className="text-moss">لن يُعاد تدريب النموذج تلقائيًا، ولن تُستبدل السجلات الموجودة (تُتخطى المكررات).</p>
            <Button onClick={() => doImport.mutate()} disabled={doImport.isPending} data-testid="import-confirm-button">تأكيد الاستيراد</Button>
          </div>
        )}
        <h3 className="mt-5 text-sm font-bold">سجل الاستيراد</h3>
        {imps.data?.length ? <ul className="mt-1 space-y-1 text-xs" data-testid="import-history">{imps.data.map((i) => <li key={i.id}>{i.filename} · {i.imported}/{i.rows} سجل · {i.classification} · {fmtTime(i.at)}</li>)}</ul> : <p className="text-xs text-moss">لا يوجد.</p>}
        <a href="/api/data/export.csv" className="mt-3 inline-block text-xs text-leaf-deep underline" data-testid="data-export-link">تصدير السجلات المستوردة (CSV)</a>
      </Box>
    </div>
  );
}
