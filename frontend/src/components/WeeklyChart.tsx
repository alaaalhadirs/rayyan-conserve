import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Coins, Droplets } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { apiGet } from "@/lib/api";
import { liters } from "@/lib/format";
import type { Mode, Weekly } from "@/lib/types";

const ZA = "#287844", ZB = "#3f8fa6";
const dayLabel = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("ar-SA-u-nu-latn", { weekday: "short", day: "numeric" });
const sar = (n: number) => `${n === 0 ? "0" : n.toFixed(n < 1 ? 3 : 2)} ريال`;

function Chart({ data, fmt, a, b, testid }: { data: Record<string, number | string>[]; fmt: (n: number) => string; a: string; b: string; testid: string }) {
  return (
    <div className="h-56 w-full" dir="ltr" data-testid={testid}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barGap={2}>
          <CartesianGrid stroke="#e7e5dc" vertical={false} />
          <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#5b6b5f" }} tickLine={false} axisLine={false} />
          <YAxis tick={{ fontSize: 11, fill: "#5b6b5f" }} tickLine={false} axisLine={false} width={40} />
          <Tooltip cursor={{ fill: "#f1efe6" }} formatter={(v) => fmt(Number(v))}
            contentStyle={{ borderRadius: 10, border: "1px solid #e7e5dc", fontFamily: "Tajawal", direction: "rtl" }} />
          <Legend wrapperStyle={{ fontSize: 12, fontFamily: "Tajawal" }} />
          <Bar dataKey={a} name="المنطقة A" fill={ZA} radius={[4, 4, 0, 0]} animationDuration={600} />
          <Bar dataKey={b} name="المنطقة B" fill={ZB} radius={[4, 4, 0, 0]} animationDuration={600} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export default function WeeklyChart() {
  const [mode, setMode] = useState<Mode | undefined>();
  const q = useQuery({ queryKey: ["reports-weekly", mode ?? "current"], queryFn: () => apiGet<Weekly>(`/reports/weekly?days=7${mode ? `&mode=${mode}` : ""}`) });
  const w = q.data;
  const data = (w?.days ?? []).map((d, i) => ({ ...d, ...(w?.costs?.days[i] ?? {}), label: dayLabel(d.date) }));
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
            <Chart data={data} fmt={(n) => `${n.toFixed(1)} لتر`} a="Z01_l" b="Z02_l" testid="weekly-water-chart" />
            <p className="text-[11px] text-moss">{w.water_basis}</p>
          </div>
          <div>
            <div className="flex items-center justify-between text-sm">
              <span className="flex items-center gap-1.5 font-medium"><Coins className="size-4 text-[#b7791f]" />تكلفة المياه (ريال)</span>
              {w.costs && <span className="num text-xs text-moss" data-testid="weekly-cost-total">A {sar(w.costs.totals.Z01)} · B {sar(w.costs.totals.Z02)}</span>}
            </div>
            {w.costs ? (
              <>
                <Chart data={data} fmt={sar} a="Z01_sar" b="Z02_sar" testid="weekly-cost-chart" />
                <p className="text-[11px] text-moss" data-testid="weekly-cost-basis">{w.cost_basis} · الإجمالي <b className="num">{sar(w.costs.totals.Z01 + w.costs.totals.Z02)}</b></p>
              </>
            ) : (
              <div className="mt-3 flex h-56 flex-col items-center justify-center gap-2 rounded-lg bg-cream text-center text-sm text-moss" data-testid="weekly-cost-unset">
                لم يُحدَّد سعر المتر المكعب بعد، لذلك لا تُعرض تكلفة.
                <Link to="/settings#alerts" className={buttonVariants({ size: "sm", variant: "outline" })} data-testid="weekly-cost-set-price">تحديد السعر</Link>
              </div>
            )}
          </div>
          <p className="text-[11px] text-moss lg:col-span-2">{w.zone_note}</p>
        </div>
      )}
    </section>
  );
}
