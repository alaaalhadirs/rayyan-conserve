import { useCallback, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BellRing, Droplets, Share2, Wifi, WifiOff, Zap } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import Garden from "@/components/Garden";
import PinDialog from "@/components/PinDialog";
import RunPanel from "@/components/RunPanel";
import ShareFlow from "@/components/ShareFlow";
import SimulationPanel from "@/components/SimulationPanel";
import ZonePanel from "@/components/ZonePanel";
import { apiGet, apiPost, ApiError } from "@/lib/api";
import { RUN_STATUS, fmtTime, liters } from "@/lib/format";
import type { Dashboard, Run, ZoneStatus } from "@/lib/types";

const errMsg = (e: unknown) => (e instanceof ApiError ? String((e.body as { detail?: string })?.detail ?? "حدث خطأ") : "تعذر الاتصال بالخادم");

function Stat({ label, value, testid, tone = "" }: { label: string; value: string; testid: string; tone?: string }) {
  return (
    <div className="min-w-0 px-4 py-2.5">
      <div className="text-[11px] text-moss">{label}</div>
      <div className={`truncate text-sm font-bold ${tone}`} data-testid={testid}>{value}</div>
    </div>
  );
}

export default function Home() {
  const qc = useQueryClient();
  const dash = useQuery({
    queryKey: ["dashboard"], queryFn: () => apiGet<Dashboard>("/dashboard"),
    refetchInterval: (q) => (q.state.data?.run && ["awaiting_device", "running", "awaiting_verification"].includes(q.state.data.run.status) ? 2000 : 15000),
  });
  const [selected, setSelected] = useState("Z02");
  const [simZone, setSimZone] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ zone: string; vwc: number; status: ZoneStatus; label: string } | null>(null);
  const [sharing, setSharing] = useState(false);
  const [transfer, setTransfer] = useState(false);
  const [pinFor, setPinFor] = useState<{ volume: number; override: boolean } | null>(null);
  const onPreview = useCallback((p: typeof preview) => setPreview(p), []);
  const refresh = () => qc.invalidateQueries({ queryKey: ["dashboard"] });

  const exec = useMutation({
    mutationFn: (b: { zone_id: string; volume_l: number; override_review: boolean; pin?: string }) => apiPost<Run>("/runs", b),
    onSuccess: (r) => { toast.success(r.mode === "simulation" ? "بدأت عملية ري محاكاة (لا أمر فعلي)" : "أُرسل الأمر — بانتظار استجابة الجهاز"); refresh(); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const stop = useMutation({ mutationFn: (id: string) => apiPost<Run>(`/runs/${id}/stop`), onSuccess: () => { toast("تم إيقاف الري"); refresh(); }, onError: (e) => toast.error(errMsg(e)) });
  const emergency = useMutation({ mutationFn: () => apiPost<{ note: string }>("/runs/emergency-stop"), onSuccess: (r) => { toast.warning(r.note); refresh(); } });
  const defer = useMutation({ mutationFn: (z: string) => apiPost(`/decisions/${z}/accept-defer`), onSuccess: () => { toast.success("تم اعتماد التوصية وتسجيلها"); refresh(); }, onError: (e) => toast.error(errMsg(e)) });
  const later = useMutation({ mutationFn: () => apiPost("/experiences/share-offer/later"), onSuccess: refresh });
  const ack = useMutation({ mutationFn: (k: string) => apiPost(`/alerts/${encodeURIComponent(k)}/ack`), onSuccess: refresh });

  const d = dash.data;
  const offline = dash.isError;
  const zone = d?.zones.find((z) => z.id === selected);
  const run = d?.run ?? null;
  const active = !!run && ["awaiting_device", "running"].includes(run.status);
  const confirmedRunning = active && run!.status === "running";
  const zoneLevel = confirmedRunning && (run!.mode === "simulation" || !run!.shared_pump);
  const critical = d?.alerts.filter((a) => a.status === "active" && a.severity === "critical") ?? [];

  const execute = (volume: number, override: boolean, zoneId = zone?.id) => {
    if (!d || !zoneId) return;
    setSelected(zoneId);
    if (d.mode === "live") setPinFor({ volume, override });
    else exec.mutate({ zone_id: zoneId, volume_l: volume, override_review: override });
  };
  const liveBlocked = d?.mode === "live" && !d.physical_control_enabled;

  const w = d?.water;
  const used = w ? Math.min(100, (w.consumed_l / w.budget_l) * 100) : 0;
  const reserved = w ? Math.min(100 - used, (w.reserved_l / w.budget_l) * 100) : 0;
  const energyToday = d ? d.energy.today_wh : null;

  return (
    <div className="space-y-4">
      {/* 1. compact status bar */}
      <section className="grid grid-cols-2 divide-line overflow-hidden rounded-2xl border border-line bg-white sm:grid-cols-3 lg:grid-cols-5 lg:divide-x lg:divide-x-reverse" data-testid="status-bar">
        <Stat label="وضع التشغيل" value={offline ? "غير متصل بالخادم" : d?.mode === "live" ? "تشغيل فعلي" : "محاكاة"} testid="status-mode" />
        <div className="px-4 py-2.5">
          <div className="text-[11px] text-moss">اتصال الجهاز</div>
          <div className="flex items-center gap-1.5 text-sm font-bold" data-testid="status-device">
            {d?.device.connected ? <><Wifi className="size-4 text-leaf" />متصل</> : <><WifiOff className="size-4 text-moss" />{d?.mode === "simulation" ? "غير مطلوب (محاكاة)" : "غير متصل"}</>}
          </div>
        </div>
        <Stat label="حالة الري" value={active ? RUN_STATUS[run!.status] : "لا يوجد ري جارٍ"} testid="status-irrigation" tone={active ? "text-water-deep" : ""} />
        <Stat label="المنطقة ذات الأولوية" value={d?.priority ? d.priority.name : "لا توجد منطقة تحتاج الري"} testid="status-priority" />
        <Stat label="استهلاك اليوم / المتبقي" value={w ? `${liters(w.consumed_l)} / ${liters(w.remaining_l)}` : "—"} testid="status-water" />
      </section>
      {d?.priority && <p className="text-xs text-moss" data-testid="priority-reason">{d.priority.reason}</p>}
      {offline && <p className="rounded-lg border border-line bg-white p-3 text-sm" data-testid="offline-notice">تعذر الوصول إلى خادم ريّان. تُعرض الواجهة دون بيانات حتى يعود الاتصال.</p>}

      {critical.length > 0 && (
        <section className="space-y-2" data-testid="critical-alerts">
          {critical.slice(0, 3).map((a) => (
            <div key={a.key} className="flex flex-wrap items-center gap-3 rounded-lg border border-[#fca5a5] bg-[#fee2e2] px-4 py-2 text-sm text-[#7f1d1d]">
              <BellRing className="size-4" /><b>{a.title}</b><span>— {a.target}: {a.explanation} {a.action}</span>
              <Button size="xs" variant="outline" className="mr-auto" onClick={() => ack.mutate(a.key)} data-testid={`alert-ack-${a.key}`}>تم الاطلاع</Button>
            </div>
          ))}
        </section>
      )}

      {/* share notification */}
      {d?.share_offer && !sharing && (
        <section className="flex flex-wrap items-center gap-3 rounded-xl border border-leaf/30 bg-meadow px-4 py-3" data-testid="share-offer">
          <Share2 className="size-5 text-leaf-deep" />
          <p className="flex-1 text-sm text-forest">{d.share_offer.message}</p>
          <Button size="sm" onClick={() => { setSharing(true); setSelected("Z02"); }} data-testid="share-offer-review">عرض التجربة والموافقة</Button>
          <Button size="sm" variant="ghost" onClick={() => later.mutate()} data-testid="share-offer-later">لاحقًا</Button>
        </section>
      )}

      {/* 2 + 3. garden + contextual panel */}
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-7">
          <section className="rounded-2xl border border-line bg-white p-4" data-testid="garden-section">
            <div className="flex flex-wrap items-center justify-between gap-2 px-2 pt-1">
              <h2 className="text-lg font-bold text-forest">تمثيل الحديقة والري</h2>
              <span className="text-xs text-moss">{d?.mode === "live" ? "الرطوبة من آخر قراءة حية" : "الرطوبة من بيانات المحاكاة"} · اضغط على منطقة لعرض توصيتها</span>
            </div>
            {w && (
              <div className="mt-2 flex flex-wrap gap-2 px-2 text-xs" data-testid="garden-consumption">
                <span className="flex items-center gap-1.5 rounded-full bg-water-soft px-3 py-1 text-navy"><Droplets className="size-3.5" />مياه اليوم <b className="num" data-testid="garden-water-today">{liters(w.consumed_l)}</b>{!w.measured && " (محاكاة)"}</span>
                <span className="flex items-center gap-1.5 rounded-full bg-[#fef3c7] px-3 py-1 text-[#78350f]"><Zap className="size-3.5" />{d?.energy.measured_wh ? "كهرباء اليوم" : "كهرباء تقديرية"} <b className="num" data-testid="garden-energy-today">{energyToday == null ? "—" : `${energyToday.toFixed(1)} واط·ساعة`}</b></span>
                <span className="self-center text-[11px] text-moss" data-testid="garden-energy-basis">{d?.pump.meter_connected ? `عداد الكهرباء متصل: ${d.pump.measured_power_w ?? 0} واط الآن` : `${d?.pump.basis} (${d?.pump.power_w} واط)`} · {d?.energy.basis}</span>
              </div>
            )}
            <Garden
              zones={(d?.zones ?? [{ id: "Z01", name: "المنطقة A" }, { id: "Z02", name: "المنطقة B" }].map((z) => ({ ...z, state: null, decision: null }))).map((z) => ({
                id: z.id, name: z.name, status: (z.decision?.status ?? "nodata") as ZoneStatus, vwc: z.state?.pre_vwc ?? null,
                rec: z.decision ? { action: z.decision.action, label: z.decision.label, volume_l: z.decision.volume_l, timing: z.decision.timing } : null,
              }))}
              pump={d?.pump ?? null}
              run={active && run ? run : null}
              canIrrigate={!!d && !active && !liveBlocked && !exec.isPending}
              blockReason={active ? "توجد عملية ري جارية" : liveBlocked ? "التحكم الفعلي معطّل حتى اكتمال اختبارات السلامة" : ""}
              onIrrigate={(zid, vol, action) => execute(vol, action === "review", zid)}
              selected={selected} onSelect={setSelected}
              irrigatingZone={zoneLevel ? run!.zone_id : null}
              systemIrrigating={confirmedRunning && !zoneLevel}
              transfer={transfer} simulated={preview}
            />
            <div className="flex flex-wrap gap-x-4 gap-y-1 px-2 text-xs text-forest" data-testid="garden-legend">
              {[["#9db35a", "تحتاج ريًا"], ["#3f9a4a", "رطوبة مناسبة"], ["#c2b067", "حرج"], ["#4f9f8a", "قيد الري"], ["#a3a8a0", "لا بيانات"], ["#8fb9c6", "عمق الرطوبة في التربة"]].map(([c, l]) => (
                <span key={l} className="flex items-center gap-1.5"><span className="size-3 rounded-sm" style={{ background: c }} />{l}</span>
              ))}
            </div>
            <p className="px-2 pb-1 pt-1 text-[11px] text-moss">لون العشب يمثل حالة رطوبة التربة المقاسة أو المحاكاة، وليس قياسًا لصحة النبات.
              {d && !d.independent_valves && " المضخة مشتركة: لا يوجد تحكم مستقل مثبت لكل منطقة."}</p>
          </section>
          {simZone && d && <SimulationPanel zoneId={simZone} mode={d.mode} onClose={() => setSimZone(null)} onPreview={onPreview} />}
          {run && d && (
            <RunPanel run={run} currentVwc={d.zones.find((z) => z.id === run.zone_id)?.state?.pre_vwc ?? null}
              onStop={() => stop.mutate(run.id)} onEmergency={() => emergency.mutate()} busy={stop.isPending || emergency.isPending} />
          )}
        </div>
        <div className="space-y-4 lg:col-span-5">
          {sharing && d?.share_offer ? (
            <ShareFlow offer={d.share_offer} onClose={() => setSharing(false)} onTransfer={setTransfer} />
          ) : zone && d ? (
            <ZonePanel zone={zone} dash={d} busy={exec.isPending || defer.isPending}
              onSimulate={() => setSimZone(zone.id)} onExecute={execute} onAcceptDefer={() => defer.mutate(zone.id)} />
          ) : (
            <section className="h-64 animate-pulse rounded-2xl border border-line bg-white" data-testid="zone-panel-skeleton" />
          )}
        </div>
      </div>

      {/* 4. water conservation  + 5. history */}
      <div className="grid gap-4 lg:grid-cols-12">
        <section className="rounded-2xl border border-line bg-white p-5 lg:col-span-7" data-testid="water-section">
          <h2 className="flex items-center gap-2 text-base font-bold"><Droplets className="size-5 text-water-deep" />ترشيد المياه اليوم</h2>
          {w ? (
            <>
              <div className="mt-4 flex h-4 w-full overflow-hidden rounded-full bg-meadow" aria-label="ميزانية المياه اليومية">
                <div className="h-full bg-water-deep" style={{ width: `${used}%` }} />
                <div className="h-full bg-water" style={{ width: `${reserved}%` }} />
              </div>
              <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs">
                <span><span className="ml-1 inline-block size-2 rounded-sm bg-water-deep" />مستهلك <b className="num" data-testid="water-consumed">{liters(w.consumed_l)}</b></span>
                <span><span className="ml-1 inline-block size-2 rounded-sm bg-water" />محجوز <b className="num">{liters(w.reserved_l)}</b></span>
                <span><span className="ml-1 inline-block size-2 rounded-sm bg-meadow ring-1 ring-line" />متبقٍ <b className="num" data-testid="water-remaining">{liters(w.remaining_l)}</b> من {liters(w.budget_l)}</span>
              </div>
              <p className="mt-1 text-[11px] text-moss">{w.basis}{!w.measured && " · قيم المحاكاة ليست استهلاكًا مقاسًا"}</p>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <div className="rounded-lg bg-water-soft p-3" data-testid="water-savings">
                  <div className="text-xs text-water-deep">التوفير مقارنة بالري التقليدي</div>
                  {w.savings.status === "unavailable" ? (
                    <>
                      <p className="mt-1 text-sm text-navy">{w.savings.message}</p>
                      <Link to="/settings#baseline" className={buttonVariants({ size: "sm", variant: "outline", className: "mt-2" })} data-testid="water-set-baseline">تحديد خط الأساس</Link>
                    </>
                  ) : (
                    <>
                      <p className="num mt-1 text-xl font-medium text-navy">{liters(w.savings.saved_l)} <span className="text-sm">({w.savings.saved_pct}%)</span></p>
                      <p className="text-[11px] text-water-deep">{w.savings.status === "simulated" ? "توفير محاكى" : "توفير مقاس"} — {w.savings.message}</p>
                    </>
                  )}
                </div>
                <div className="rounded-lg bg-meadow p-3">
                  <div className="text-xs text-leaf-deep">قرارات تجنّبت ريًا غير ضروري</div>
                  <p className="num mt-1 text-xl font-medium" data-testid="water-avoided">{w.avoided_events}</p>
                  <p className="text-[11px] text-moss">عدد مرات اعتماد التأجيل أو «لا حاجة للري» — لا يُحوَّل إلى لترات دون خط أساس.</p>
                </div>
              </div>
            </>
          ) : <div className="mt-4 h-24 animate-pulse rounded-lg bg-cream" />}
        </section>
        <section className="rounded-2xl border border-line bg-white p-5 lg:col-span-5" data-testid="history-section">
          <h2 className="text-base font-bold">السجل التشغيلي الأخير</h2>
          {d?.history.length ? (
            <ol className="mt-3 space-y-2 border-r-2 border-line pr-4">
              {d.history.map((h) => (
                <li key={h.id} className="relative text-sm">
                  <span className="absolute -right-[21px] top-1.5 size-2.5 rounded-full bg-leaf" aria-hidden />
                  <div>{h.text}</div>
                  <div className="num text-[11px] text-moss">{fmtTime(h.at)}</div>
                </li>
              ))}
            </ol>
          ) : <p className="mt-3 text-sm text-moss" data-testid="history-empty">لا توجد عمليات بعد.</p>}
          {d && d.alert_count > critical.length && (
            <Link to="/reports" className="mt-3 block text-xs text-leaf-deep underline" data-testid="history-more-alerts">تنبيهات أخرى: {d.alert_count - critical.length}</Link>
          )}
        </section>
      </div>

      <PinDialog open={!!pinFor} title="تأكيد أمر ري فعلي" description="سيُرسل أمر تشغيل للمضخة الفعلية. أدخل رمز التشغيل للتأكيد."
        onClose={() => setPinFor(null)} busy={exec.isPending}
        onConfirm={(pin) => { if (zone && pinFor) exec.mutate({ zone_id: zone.id, volume_l: pinFor.volume, override_review: pinFor.override, pin }); setPinFor(null); }} />
    </div>
  );
}
