import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pause, Play, RotateCcw, X } from "lucide-react";
import { toast } from "sonner";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { apiGet, apiPost, ApiError } from "@/lib/api";
import { fmtDur, liters, pct, zoneName } from "@/lib/format";
import type { Mode, ReplayData, SimResult, ZoneStatus } from "@/lib/types";

interface Props {
  zoneId: string;
  mode: Mode;
  onClose: () => void;
  onPreview: (p: { zone: string; vwc: number; status: ZoneStatus; label: string } | null) => void;
}

const statusOf = (v: number): ZoneStatus => (v < 0.1 ? "critical" : v < 0.105 ? "amber" : "ok");
const VOLS = [0, 9.5, 45];

export default function SimulationPanel({ zoneId, mode, onClose, onPreview }: Props) {
  const qc = useQueryClient();
  const [volume, setVolume] = useState(45);
  const [delay, setDelay] = useState(0);
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const sim = useMutation({
    mutationFn: () => apiPost<SimResult>("/simulate", { zone_id: zoneId, volume_l: volume, delay_h: delay }),
    onSuccess: () => { setT(0); setPlaying(false); },
    onError: (e) => toast.error(e instanceof ApiError ? String((e.body as { detail?: string })?.detail ?? "تعذرت المحاكاة") : "تعذرت المحاكاة"),
  });
  const res = sim.data;
  const end = res ? res.points[res.points.length - 1].t_min : 0;

  useEffect(() => {
    if (!playing || !res) return;
    const id = setInterval(() => setT((x) => { const n = x + end / 60; if (n >= end) { setPlaying(false); return end; } return n; }), 100);
    return () => clearInterval(id);
  }, [playing, res, end]);

  const vwcAt = useMemo(() => {
    if (!res) return null;
    const p = res.points;
    for (let i = 1; i < p.length; i++) if (t <= p[i].t_min) {
      const f = (t - p[i - 1].t_min) / (p[i].t_min - p[i - 1].t_min || 1);
      return p[i - 1].vwc + f * (p[i].vwc - p[i - 1].vwc);
    }
    return p[p.length - 1].vwc;
  }, [res, t]);

  useEffect(() => {
    if (vwcAt == null) { onPreview(null); return; }
    onPreview({ zone: zoneId, vwc: vwcAt, status: statusOf(vwcAt), label: "محاكاة — ليست قياسًا" });
  }, [vwcAt, zoneId, onPreview]);
  useEffect(() => () => onPreview(null), [onPreview]);

  const replay = useQuery({ queryKey: ["replay"], queryFn: () => apiGet<ReplayData>("/replay"), enabled: mode === "simulation" });
  const seek = useMutation({
    mutationFn: (index: number) => apiPost<{ index: number }>("/replay/seek", { index }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["dashboard"] }); qc.invalidateQueries({ queryKey: ["replay"] }); },
  });

  return (
    <section className="rounded-xl border border-water/50 bg-white p-5" data-testid="simulation-panel">
      <div className="flex items-center justify-between">
        <h3 className="text-base font-bold text-forest">المحاكاة — {zoneName(zoneId)}</h3>
        <Button size="icon-sm" variant="ghost" onClick={onClose} aria-label="إغلاق المحاكاة" data-testid="simulation-close"><X className="size-4" /></Button>
      </div>
      <Tabs defaultValue="predict" className="mt-2">
        <TabsList>
          <TabsTrigger value="predict" data-testid="sim-tab-predict">محاكاة تنبؤية</TabsTrigger>
          {mode === "simulation" && <TabsTrigger value="replay" data-testid="sim-tab-replay">إعادة تشغيل تاريخية</TabsTrigger>}
        </TabsList>
        <TabsContent value="predict" className="space-y-3 pt-3">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-moss">الكمية:</span>
            {VOLS.map((v) => (
              <Button key={v} size="sm" variant={volume === v ? "default" : "outline"} onClick={() => setVolume(v)} data-testid={`sim-volume-${v}`}>{v === 0 ? "بدون ري" : `${v} لتر`}</Button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-moss">التوقيت:</span>
            {[0, 3, 6].map((d) => (
              <Button key={d} size="sm" variant={delay === d ? "default" : "outline"} onClick={() => setDelay(d)} data-testid={`sim-delay-${d}`}>{d === 0 ? "الآن" : `بعد ${d} ساعات`}</Button>
            ))}
          </div>
          <Button onClick={() => sim.mutate()} disabled={sim.isPending} data-testid="sim-run-button">تشغيل المحاكاة</Button>
          {res && (
            <div className="space-y-3 rounded-lg bg-cream p-3 text-sm" data-testid="sim-result">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div><div className="text-xs text-moss">الرطوبة الابتدائية</div><div className="num">{pct(res.initial_vwc)}</div></div>
                <div><div className="text-xs text-moss">قبل الري</div><div className="num">{pct(res.before_vwc)}</div></div>
                <div><div className="text-xs text-moss">الاستجابة المتوقعة</div><div className="num font-medium" data-testid="sim-after">{res.volume_l === 0 ? "بدون ري" : pct(res.after_vwc)}</div></div>
                <div><div className="text-xs text-moss">استهلاك المياه المتوقع</div><div className="num">{liters(res.volume_l)}</div></div>
              </div>
              <p className="text-xs">المدة المقترحة: <span className="num">{res.duration_min} دقيقة</span> · {res.safe ? "التوقيت آمن (فوق حد الاحتياج)" : "⚠ التأجيل يخفض الرطوبة تحت حد الاحتياج"}</p>
              <p className="text-xs">مقارنة بالتوصية الحالية: <b>{res.recommendation.label}</b>{res.recommendation.volume_l ? ` — ${res.recommendation.volume_l} لتر` : ""}{res.recommendation.after_vwc ? ` → ${pct(res.recommendation.after_vwc)}` : ""}</p>
              {res.ood.length > 0 && <p className="text-xs text-[#92400e]">المدخلات خارج نطاق النموذج؛ لا تنبؤ موثوق لهذا البديل.</p>}
              <div className="flex items-center gap-2">
                <Button size="icon-sm" variant="outline" onClick={() => setPlaying(!playing)} aria-label={playing ? "إيقاف مؤقت" : "تشغيل"} data-testid="sim-play-toggle">{playing ? <Pause className="size-4" /> : <Play className="size-4" />}</Button>
                <Button size="icon-sm" variant="outline" onClick={() => { setPlaying(false); setT(0); }} aria-label="إعادة" data-testid="sim-reset"><RotateCcw className="size-4" /></Button>
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-water-soft"><div className="h-full bg-leaf" style={{ width: `${end ? (t / end) * 100 : 0}%` }} /></div>
                <span className="num text-xs" data-testid="sim-clock">زمن المحاكاة: {fmtDur(t)}</span>
              </div>
              <p className="text-[11px] text-moss">سرعة التشغيل لا تمثل الزمن الحقيقي. {res.limitations.join(" ")}</p>
            </div>
          )}
        </TabsContent>
        {mode === "simulation" && (
          <TabsContent value="replay" className="pt-3" data-testid="replay-panel">
            <p className="text-xs text-moss">{replay.data?.label}</p>
            <div className="mt-2 h-44">
              {replay.data && (
                <ResponsiveContainer>
                  <LineChart data={replay.data.points.map((p) => ({ ...p, h: new Date(p.t).getHours() + ":00", a: p.a * 100, b: p.b * 100 }))}>
                    <CartesianGrid stroke="#e2e8d8" strokeDasharray="3 3" />
                    <XAxis dataKey="h" tick={{ fontSize: 10 }} interval={7} />
                    <YAxis domain={[6, 17]} tick={{ fontSize: 10 }} unit="%" width={36} />
                    <Tooltip formatter={(v: number, n: string) => [`${v.toFixed(1)}%`, n === "a" ? "المنطقة A" : "المنطقة B"]} />
                    <ReferenceLine y={10.5} stroke="#b45309" strokeDasharray="4 4" />
                    <Line dataKey="a" stroke="#287844" dot={false} strokeWidth={2} />
                    <Line dataKey="b" stroke="#1e6b7b" dot={false} strokeWidth={2} />
                  </LineChart>
                </ResponsiveContainer>
              )}
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              {[-24, -1, 1, 24].map((d) => (
                <Button key={d} size="sm" variant="outline" disabled={seek.isPending || !replay.data}
                  onClick={() => replay.data && seek.mutate(replay.data.index + d)} data-testid={`replay-seek-${d}`}>
                  {d > 0 ? `+${d}` : d} ساعة
                </Button>
              ))}
            </div>
          </TabsContent>
        )}
      </Tabs>
    </section>
  );
}
