import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Droplets, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiGet } from "@/lib/api";
import { liters } from "@/lib/format";
import type { Mode, Weekly } from "@/lib/types";

const ZA = "#287844", ZB = "#3f8fa6";
const dayLabel = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("ar-SA-u-nu-latn", { weekday: "short", day: "numeric" });

function Chart({ data, unit, a, b, testid }: { data: Record<string, number | string>[]; unit: string; a: string; b: string; testid: string }) {
  return (
    <div className="h-56 w-full" dir="ltr" data-testid={testid}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barGap={2}>
          <CartesianGrid stroke="#e7e5dc" vertical={false} />
          <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#5b6b5f" }} tickLine={false} axisLine={false} />
          <YAxis tick={{ fontSize: 11, fill: "#5b6b5f" }} tickLine={false} axisLine={false} width={40} />
          <Tooltip cursor={{ fill: "#f1efe6" }} formatter={(v) => `${Number(v).toFixed(1)} ${unit}`}
            contentStyle={{ borderRadius: 10, border: "1px solid #e7e5dc", fontFamily: "Tajawal", direction: "rtl" }} />
          <Legend wrapperStyle={{ fontSize: 12, fontFamily: "Tajawal" }} />
          <Bar dataKey={a} name="المنطقة A" fill={ZA} radius={[4, 4, 0, 0]} animationDuration={600} />
          <Bar dataKey={b} name="المنطقة B" fill={ZB} radius={[4, 4, 0, 0]} animationDuration={600} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export default function WeeklyChart({ defaultMode }: { defaultMode?: Mode }) {
  const [mode, setMode] = useState<Mode | undefined>(defaultMode);
  const q = useQuery({ queryKey: ["reports-weekly", mode ?? "current"], queryFn: () => apiGet<Weekly>(`/reports/weekly?days=7${mode ? `&mode=${mode}` : ""}`) });
  const w = q.data;
  const data = (w?.days ?? []).map((d) => ({ ...d, label: dayLabel(d.date) }));
  const cur = mode ?? w?.mode;
  return (
    <section className="rounded-xl border border-line bg-white p-4" data-testid="weekly-chart">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-bold">الاستهلاك الأسبوعي لكل منطقة</h2>
        <div className="flex gap-1.5">
          {(["simulation", "live"] as Mode[]).map((m) => (
            <Button key={m} size="xs" variant={cur === m ? "default" : "outline"} onClick={() => setMode(m)} data-testid={`weekly-mode-${m}`}>
              {m === "simulation" ? "محاكاة" : "تشغيل فعلي"}
            </Button>
          ))}
        </div>
      </div>
      {q.isLoading ? <div className="mt-3 h-56 animate-pulse rounded-lg bg-cream" /> : w && (
        <div className="mt-3 grid gap-4 lg:grid-cols-2">
          <div>
            <div className="flex items-center justify-between text-sm">
              <span className="flex items-center gap-1.5 font-medium"><Droplets className="size-4 text-water-deep" />المياه (لتر)</span>
              <span className="num text-xs text-moss" data-testid="weekly-water-total">A {liters(w.totals.Z01.water_l)} · B {liters(w.totals.Z02.water_l)}</span>
            </div>
            <Chart data={data} unit="لتر" a="Z01_l" b="Z02_l" testid="weekly-water-chart" />
            <p className="text-[11px] text-moss">{w.water_basis}</p>
          </div>
          <div>
            <div className="flex items-center justify-between text-sm">
              <span className="flex items-center gap-1.5 font-medium"><Zap className="size-4 text-[#c99a2e]" />الكهرباء (واط·ساعة)</span>
              <span className="num text-xs text-moss" data-testid="weekly-energy-total">A {w.totals.Z01.energy_wh.toFixed(1)} · B {w.totals.Z02.energy_wh.toFixed(1)}</span>
            </div>
            <Chart data={data} unit="واط·س" a="Z01_wh" b="Z02_wh" testid="weekly-energy-chart" />
            <p className="text-[11px] text-moss" data-testid="weekly-energy-basis">{w.energy_basis}</p>
          </div>
          <p className="text-[11px] text-moss lg:col-span-2">{w.zone_note}</p>
        </div>
      )}
    </section>
  );
}
