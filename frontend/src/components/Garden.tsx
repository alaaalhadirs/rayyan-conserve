import { Droplets, Timer, Sprout } from "lucide-react";
import { Button } from "@/components/ui/button";
import { STATUS, liters, pct } from "@/lib/format";
import type { ActionKey, ZoneStatus } from "@/lib/types";

export interface GardenZone {
  id: string; name: string; status: ZoneStatus; vwc: number | null;
  rec?: { action: ActionKey; label: string; volume_l: number; timing: string } | null;
}
interface Props {
  zones: GardenZone[];
  selected: string;
  onSelect: (id: string) => void;
  irrigatingZone?: string | null;      // confirmed zone-level irrigation (sim or live w/ valves)
  systemIrrigating?: boolean;          // shared pump running, zone unknown
  transfer?: boolean;                  // experience A -> B
  simulated?: { zone: string; vwc: number; status: ZoneStatus; label: string } | null;
  pump?: { flow_l_min: number } | null;
  run?: { zone_id: string; delivered_l: number; target_l: number; mode: string} | null;
  canIrrigate?: boolean;
  blockReason?: string;
  onIrrigate?: (zoneId: string, volume: number, action: ActionKey) => void;
  leaks?: { id: string; zone_id: string | null; title: string }[];
}

type P = [number, number];
const W = 170, H = 85, D = 62;
const POS: Record<string, P> = { Z02: [300, 232], Z01: [600, 342] };
const PUMP: P = [228, 470];
// grass colour per moisture state (soil-moisture, not plant health)
const GRASS: Record<ZoneStatus, [string, string]> = {
  ok: ["#4f9a3c", "#3c7f2e"], amber: ["#93a83e", "#788b2f"], critical: ["#c3a65a", "#a2843f"],
  irrigating: ["#3f8f45", "#2f7337"], nodata: ["#9aa39a", "#848c84"],
};
const NEEDS: ActionKey[] = ["irrigate_now", "defer", "review"];
const pts = (a: P[]) => a.map((p) => p.join(",")).join(" ");
const at = (cx: number, cy: number, u: number, v: number): P => [cx + (u - v) * W, cy + (u + v) * H]; // u,v in [-0.5..0.5]

function Block({ id, cx, cy, status, vwc, wet }: { id: string; cx: number; cy: number; status: ZoneStatus; vwc: number | null; wet: boolean }) {
  const top: P[] = [[cx, cy - H], [cx + W, cy], [cx, cy + H], [cx - W, cy]];
  const left: P[] = [[cx - W, cy], [cx, cy + H], [cx, cy + H + D], [cx - W, cy + D]];
  const right: P[] = [[cx, cy + H], [cx + W, cy], [cx + W, cy + D], [cx, cy + H + D]];
  const [g1, g2] = GRASS[status];
  const depth = vwc == null ? 0 : Math.max(0.08, Math.min(1, vwc / 0.45)) * (D - 10); // moisture depth band
  return (
    <g>
      <ellipse cx={cx + 20} cy={cy + H + D + 6} rx={W + 30} ry={26} fill="#2b3a22" opacity={0.12} filter="url(#blur8)" />
      <polygon points={pts(left)} fill="url(#soilL)" />
      <polygon points={pts(left)} fill="url(#pebbles)" opacity={0.55} />
      <polygon points={pts(right)} fill="url(#soilR)" />
      <polygon points={pts(right)} fill="url(#pebbles)" opacity={0.45} />
      {depth > 0 && (
        <polygon points={pts([[cx, cy + H + 8], [cx + W, cy + 8], [cx + W, cy + 8 + depth], [cx, cy + H + 8 + depth]])}
          fill="url(#moist)" style={{ transition: "all 0.8s ease" }} data-testid={`garden-moisture-band-${id}`} />
      )}
      {/* grass lip */}
      <polygon points={pts([[cx - W, cy], [cx, cy + H], [cx, cy + H + 7], [cx - W, cy + 7]])} fill={g2} />
      <polygon points={pts([[cx, cy + H], [cx + W, cy], [cx + W, cy + 7], [cx, cy + H + 7]])} fill={g2} opacity={0.85} />
      <polygon points={pts(top)} fill={`url(#lawn-${id})`} style={{ transition: "fill 0.6s ease" }} />
      <defs>
        <linearGradient id={`lawn-${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={g1} /><stop offset="100%" stopColor={g2} />
        </linearGradient>
      </defs>
      <polygon points={pts(top)} fill="url(#blades)" opacity={0.9} />
      {/* mowing stripes */}
      {[-0.3, -0.1, 0.1, 0.3].map((u) => {
        const a = at(cx, cy, u - 0.05, -0.5), b = at(cx, cy, u + 0.05, -0.5), c = at(cx, cy, u + 0.05, 0.5), d = at(cx, cy, u - 0.05, 0.5);
        return <polygon key={u} points={pts([a, b, c, d])} fill="#ffffff" opacity={0.06} />;
      })}
      {wet && <polygon points={pts(top)} fill="#163d2a" opacity={0.28} className="anim-pulse" style={{ mixBlendMode: "multiply" }} />}
      {wet && <polygon points={pts(top)} fill="url(#sheen)" className="anim-pulse" />}
    </g>
  );
}

function Sprinkler({ x, y, active, delay }: { x: number; y: number; active: boolean; delay: number }) {
  return (
    <g pointerEvents="none">
      <ellipse cx={x} cy={y} rx={7} ry={3.5} fill="#1f2a1c" opacity={0.35} />
      <rect x={x - 3} y={y - (active ? 16 : 7)} width={6} height={active ? 16 : 7} rx={2} fill="#5d6b63" style={{ transition: "all 0.4s ease" }} />
      <circle cx={x} cy={y - (active ? 17 : 8)} r={4.5} fill={active ? "#1e6b7b" : "#3a4a42"} />
      {active && (
        <>
          <ellipse cx={x} cy={y - 6} rx={78} ry={36} fill="url(#mist)" className="anim-mist" style={{ animationDelay: `${delay}s` }} />
          <g className="anim-spray" style={{ animationDelay: `${delay}s` }}>
            {[-64, -38, -14, 14, 38, 64].map((dx, i) => (
              <path key={dx} d={`M${x},${y - 19} Q${x + dx * 0.45},${y - 78 + Math.abs(dx) * 0.35} ${x + dx * 1.05},${y - 6 + (i % 2) * 6}`}
                stroke="url(#jet)" strokeWidth={2.6} fill="none" strokeLinecap="round" strokeDasharray="2 5" className="anim-dash" />
            ))}
          </g>
          {Array.from({ length: 12 }).map((_, i) => {
            const dx = ((i * 47) % 130) - 65, dy = ((i * 29) % 40) - 52;
            return <circle key={i} cx={x + dx} cy={y + dy} r={1.6 + (i % 3) * 0.7} fill="#d7eef6" className="anim-drop" style={{ animationDelay: `${(i % 6) * 0.18 + delay}s` }} />;
          })}
        </>
      )}
    </g>
  );
}

function Shrub({ x, y, s = 1 }: { x: number; y: number; s?: number }) {
  return (
    <g transform={`translate(${x},${y}) scale(${s})`} pointerEvents="none" className="anim-sway">
      <ellipse cx={0} cy={4} rx={16} ry={5} fill="#1f2a1c" opacity={0.18} />
      <circle cx={-7} cy={-6} r={10} fill="#3d7a35" /><circle cx={6} cy={-8} r={11} fill="#4b8f3f" /><circle cx={0} cy={-16} r={9} fill="#5aa14a" />
      <circle cx={3} cy={-18} r={3} fill="#7cc066" opacity={0.7} />
    </g>
  );
}

function Palm({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x},${y})`} pointerEvents="none">
      <ellipse cx={14} cy={4} rx={26} ry={7} fill="#1f2a1c" opacity={0.15} />
      <path d="M0,0 C3,-30 -2,-60 6,-92" stroke="#8a6a46" strokeWidth={7} fill="none" strokeLinecap="round" />
      {[0, 1, 2, 3, 4, 5, 6].map((i) => (
        <line key={i} x1={-1} y1={-20 - i * 10} x2={7} y2={-22 - i * 10} stroke="#6f5436" strokeWidth={1.5} />
      ))}
      <g className="anim-sway" style={{ transformOrigin: "6px -92px" }}>
        {[-150, -110, -60, -20, 25, 70, 200].map((a) => (
          <path key={a} d="M6,-92 q22,-14 46,4" stroke="#3f7f36" strokeWidth={6} fill="none" strokeLinecap="round" transform={`rotate(${a + 90} 6 -92)`} />
        ))}
        <circle cx={6} cy={-90} r={5} fill="#8a5a2b" />
      </g>
    </g>
  );
}

export default function Garden({ zones, selected, onSelect, irrigatingZone, systemIrrigating, transfer, simulated, pump, run, canIrrigate = true, blockReason, onIrrigate, leaks = [] }: Props) {
  const leakOf = (id: string) => leaks.find((l) => l.zone_id === id);
  const systemLeak = leaks.find((l) => !l.zone_id);
  const [ax, ay] = POS.Z01, [bx, by] = POS.Z02;
  const pumpOn = !!(systemIrrigating || irrigatingZone);
  const arc = `M${ax},${ay - 60} Q450,${Math.min(ay, by) - 190} ${bx},${by - 60}`;
  const pipe = (id: string) => {
    const [cx, cy] = POS[id];
    const [ex, ey] = id === "Z02" ? [cx - W / 2, cy + H / 2 + D * 0.7] : [cx - W / 2, cy + H / 2 + D * 0.7];
    return `M${PUMP[0] + 22},${PUMP[1] - 18} C${PUMP[0] + 60},${PUMP[1] - 40} ${ex - 10},${ey + 30} ${ex},${ey}`;
  };
  const ordered = ["Z02", "Z01"].map((id) => zones.find((z) => z.id === id)).filter(Boolean) as GardenZone[];

  return (
    <div className="relative" data-testid="garden">
      <svg viewBox="-250 30 1150 520" className="h-auto w-full select-none" role="img" aria-label="حديقة ريّان التفاعلية: المنطقة A والمنطقة B" data-testid="garden-svg">
        <defs>
          <radialGradient id="ground" cx="50%" cy="55%" r="60%"><stop offset="0%" stopColor="#eef3e2" /><stop offset="100%" stopColor="#f7f5ee" stopOpacity={0} /></radialGradient>
          <linearGradient id="soilL" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#4a3221" /><stop offset="22%" stopColor="#5b3f29" /><stop offset="23%" stopColor="#7a5636" />
            <stop offset="62%" stopColor="#8a6644" /><stop offset="63%" stopColor="#a8916f" /><stop offset="100%" stopColor="#bba68a" />
          </linearGradient>
          <linearGradient id="soilR" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#3b281a" /><stop offset="22%" stopColor="#4a3321" /><stop offset="23%" stopColor="#664629" />
            <stop offset="62%" stopColor="#755538" /><stop offset="63%" stopColor="#937c5d" /><stop offset="100%" stopColor="#a69174" />
          </linearGradient>
          <linearGradient id="moist" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#5fb3d0" stopOpacity={0.6} /><stop offset="100%" stopColor="#5fb3d0" stopOpacity={0.08} /></linearGradient>
          <pattern id="pebbles" width="22" height="14" patternUnits="userSpaceOnUse">
            <circle cx="4" cy="4" r="1.6" fill="#d8c8a8" opacity={0.6} /><circle cx="15" cy="9" r="2.2" fill="#2e2015" opacity={0.35} /><circle cx="10" cy="2" r="0.9" fill="#fff" opacity={0.3} />
          </pattern>
          <pattern id="blades" width="12" height="8" patternUnits="userSpaceOnUse">
            <path d="M2,7 l1.4,-5 M6,8 l-1,-5.5 M9,7 l1.6,-4.5" stroke="#1f4d1c" strokeOpacity={0.35} strokeWidth={1} />
            <path d="M4,6 l0.8,-4 M11,8 l-0.6,-3.5" stroke="#d9f0b8" strokeOpacity={0.35} strokeWidth={0.9} />
          </pattern>
          <linearGradient id="sheen" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stopColor="#bfe6f2" stopOpacity={0} /><stop offset="50%" stopColor="#bfe6f2" stopOpacity={0.35} /><stop offset="100%" stopColor="#bfe6f2" stopOpacity={0} /></linearGradient>
          <radialGradient id="mist"><stop offset="0%" stopColor="#e3f4fa" stopOpacity={0.75} /><stop offset="100%" stopColor="#e3f4fa" stopOpacity={0} /></radialGradient>
          <linearGradient id="jet" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#ffffff" /><stop offset="100%" stopColor="#8cc9dc" /></linearGradient>
          <linearGradient id="tank" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stopColor="#c9d6dc" /><stop offset="50%" stopColor="#eef4f6" /><stop offset="100%" stopColor="#a9bac2" /></linearGradient>
          <filter id="blur8"><feGaussianBlur stdDeviation="8" /></filter>
        </defs>

        <ellipse cx={450} cy={330} rx={440} ry={200} fill="url(#ground)" />
        <Palm x={30} y={330} />
        <Palm x={835} y={372} />

        {/* walkway between zones */}
        <polygon points={pts([[485, 160], [545, 190], [395, 355], [335, 325]])} fill="#e6dcc7" opacity={0.9} />
        {[[470, 185], [440, 220], [410, 255], [380, 290], [352, 322]].map(([x, y], i) => (
          <ellipse key={i} cx={x} cy={y} rx={14} ry={6} fill="#cfc2a6" stroke="#b9aa8b" strokeWidth={0.8} />
        ))}

        {/* pipes from pump/tank */}
        {["Z02", "Z01"].map((id) => (
          <g key={`p${id}`}>
            <path d={pipe(id)} stroke="#7f949c" strokeWidth={7} fill="none" strokeLinecap="round" />
            <path d={pipe(id)} stroke="#a9bcc3" strokeWidth={3} fill="none" strokeLinecap="round" />
            {(systemIrrigating || irrigatingZone === id) && (
              <path d={pipe(id)} stroke="#2f9cc8" strokeWidth={4} fill="none" strokeDasharray="8 10" className="anim-dash" data-testid={`garden-pipe-flow-${id}`} />
            )}
          </g>
        ))}

        {ordered.map((z) => {
          const [cx, cy] = POS[z.id];
          const sim = simulated?.zone === z.id ? simulated : null;
          const st = sim ? sim.status : z.status;
          const isSel = selected === z.id;
          const active = irrigatingZone === z.id;
          const spr: P[] = [at(cx, cy, -0.2, -0.05), at(cx, cy, 0.2, 0.05)];
          const probe = at(cx, cy, 0.32, -0.32);
          return (
            <g key={z.id} onClick={() => onSelect(z.id)} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && onSelect(z.id)}
              tabIndex={0} role="button" aria-pressed={isSel} aria-label={`${z.name}: ${STATUS[st].label}، الرطوبة ${pct(sim ? sim.vwc : z.vwc)}`}
              className="cursor-pointer outline-none" data-testid={`garden-zone-${z.id}`}>
              <Block id={z.id} cx={cx} cy={cy} status={st} vwc={sim ? sim.vwc : z.vwc} wet={active} />
              {isSel && <polygon points={pts([[cx, cy - H - 9], [cx + W + 18, cy], [cx, cy + H + 9], [cx - W - 18, cy]])}
                fill="none" stroke="#ffffff" strokeWidth={3} strokeDasharray="10 8" className="anim-dash" />}
              {/* soil sensor probe */}
              <g pointerEvents="none">
                <rect x={probe[0] - 2} y={probe[1] - 22} width={4} height={22} rx={1.5} fill="#e9efe9" stroke="#56635b" strokeWidth={0.8} />
                <circle cx={probe[0]} cy={probe[1] - 24} r={3.2} fill={z.vwc == null ? "#9ca3af" : "#3ddc84"} className={z.vwc == null ? "" : "anim-pulse"} />
              </g>
              {spr.map(([x, y], i) => <Sprinkler key={i} x={x} y={y} active={active} delay={i * 0.4} />)}
              {leakOf(z.id) && (
                <g pointerEvents="none" data-testid={`garden-leak-${z.id}`}>
                  <polygon points={pts([[cx, cy - H], [cx + W, cy], [cx, cy + H], [cx - W, cy]])} fill="#dc2626" opacity={0.3} className="anim-pulse" />
                  <polygon points={pts([[cx, cy - H - 6], [cx + W + 12, cy], [cx, cy + H + 6], [cx - W - 12, cy]])} fill="none" stroke="#dc2626" strokeWidth={4} className="anim-pulse" />
                  <circle cx={cx} cy={cy} r={16} fill="#dc2626" opacity={0.5} className="anim-ripple" />
                  <circle cx={cx} cy={cy} r={9} fill="#dc2626" stroke="#fff" strokeWidth={2.5} />
                  <text x={cx} y={cy + 4} textAnchor="middle" fontSize={12} fontWeight={700} fill="#fff">!</text>
                </g>
              )}
              <Shrub x={cx - W + 26} y={cy + 4} s={0.8} />
              <Shrub x={cx + W - 30} y={cy - 2} s={0.7} />
            </g>
          );
        })}

        {/* water tank + pump house */}
        <g data-testid="garden-pump" pointerEvents="none">
          {systemLeak && (
            <g data-testid="garden-leak-system">
              <circle cx={PUMP[0] - 30} cy={PUMP[1] - 12} r={70} fill="#dc2626" opacity={0.18} className="anim-ripple" />
              <circle cx={PUMP[0] - 30} cy={PUMP[1] - 12} r={62} fill="none" stroke="#dc2626" strokeWidth={4} className="anim-pulse" />
            </g>
          )}
          <ellipse cx={PUMP[0] - 40} cy={PUMP[1] + 22} rx={80} ry={16} fill="#1f2a1c" opacity={0.15} />
          <rect x={PUMP[0] - 92} y={PUMP[1] - 58} width={50} height={74} rx={6} fill="url(#tank)" stroke="#8ea2aa" />
          <ellipse cx={PUMP[0] - 67} cy={PUMP[1] - 58} rx={25} ry={7} fill="#dce6ea" stroke="#8ea2aa" />
          <rect x={PUMP[0] - 88} y={PUMP[1] - 20} width={42} height={34} rx={4} fill="#2f9cc8" opacity={0.35} />
          <text x={PUMP[0] - 67} y={PUMP[1] - 28} textAnchor="middle" fontSize={11} fill="#21424e" fontFamily="Tajawal">الخزان</text>
          <rect x={PUMP[0] - 24} y={PUMP[1] - 34} width={56} height={44} rx={8} fill={pumpOn ? "#1e6b7b" : "#45594f"} style={{ transition: "fill 0.4s ease" }} />
          <circle cx={PUMP[0] + 4} cy={PUMP[1] - 14} r={11} fill="none" stroke="#e5efe9" strokeWidth={2} />
          <path d={`M${PUMP[0] + 4},${PUMP[1] - 25} v22 M${PUMP[0] - 7},${PUMP[1] - 14} h22`} stroke="#e5efe9" strokeWidth={2} className={pumpOn ? "anim-rotor" : ""} />
          <text x={PUMP[0] + 4} y={PUMP[1] + 26} textAnchor="middle" fontSize={11} fill="#33473d" fontFamily="Tajawal">{pumpOn ? "المضخة تعمل" : "المضخة"}</text>
        </g>

        {transfer && (
          <g data-testid="garden-transfer" pointerEvents="none">
            <path d={arc} stroke="#287844" strokeWidth={3} fill="none" strokeDasharray="6 8" className="anim-dash" />
            <circle r={8} fill="#287844" className="anim-pulse"><animateMotion dur="2.2s" repeatCount="indefinite" path={arc} /></circle>
            <text x={450} y={Math.min(ay, by) - 115} textAnchor="middle" fontSize={14} fill="#1f6337" fontFamily="Tajawal" fontWeight={700}>نقل تجربة الري</text>
          </g>
        )}
      </svg>

      {/* zone cards: overlaid on desktop, stacked on mobile */}
      <div className="mt-2 grid gap-2 sm:contents">
        {ordered.map((z) => {
          const sim = simulated?.zone === z.id ? simulated : null;
          const st = sim ? sim.status : z.status;
          const meta = STATUS[st];
          const v = sim ? sim.vwc : z.vwc;
          const needs = !!z.rec && z.rec.volume_l > 0 && NEEDS.includes(z.rec.action);
          const myRun = run && run.zone_id === z.id ? run : null;
          const pos = z.id === "Z02" ? { left: "0.5%", top: "2%" } : { right: "0.5%", top: "4%" };
          return (
            <div key={z.id} style={pos}
              className={`static w-full rounded-xl border bg-white/92 p-3 shadow-[0_8px_24px_-12px_rgba(23,63,42,0.35)] backdrop-blur-sm transition-[border-color,box-shadow] duration-300 sm:absolute sm:w-[200px] ${selected === z.id ? "border-forest/50" : "border-line"}`}
              data-testid={`garden-card-${z.id}`}>
              <button type="button" onClick={() => onSelect(z.id)} className="flex w-full items-center justify-between gap-2 text-right" data-testid={`garden-card-select-${z.id}`}>
                <span className="flex items-center gap-1.5 text-sm font-bold text-forest"><Sprout className="size-4 text-leaf" />{z.name}</span>
                <span className="num text-base font-medium text-forest" data-testid={`garden-card-vwc-${z.id}`}>{pct(v)}</span>
              </button>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-meadow">
                <div className="h-full rounded-full transition-[width] duration-700" style={{ width: `${v == null ? 0 : Math.min(100, (v / 0.45) * 100)}%`, background: meta.fill }} />
              </div>
              {leakOf(z.id) && (
                <div className="mt-1.5 flex items-center gap-1.5 rounded-md bg-[#fee2e2] px-2 py-1 text-[11px] font-bold text-[#b91c1c]" data-testid={`garden-card-leak-${z.id}`}>
                  <span className="relative flex size-2"><span className="absolute inline-flex size-full animate-ping rounded-full bg-[#dc2626]" /><span className="relative size-2 rounded-full bg-[#dc2626]" /></span>
                  {leakOf(z.id)!.title} — أُوقفت المضخة
                </div>
              )}
              <div className="mt-1.5 text-[11px] font-medium" style={{ color: meta.text }} data-testid={`garden-card-status-${z.id}`}>{sim ? `${sim.label} (محاكاة)` : meta.label}</div>

              {myRun ? (
                <div className="mt-2 space-y-1 rounded-lg bg-water-soft p-2 text-[11px] text-navy" data-testid={`garden-card-run-${z.id}`}>
                  <div className="flex items-center gap-1 font-bold"><Droplets className="size-3.5 anim-pulse" />الري جارٍ {myRun.mode === "simulation" ? "(محاكاة)" : ""}</div>
                  <div className="flex justify-between gap-1"><span>المياه المستهلكة</span><b className="num whitespace-nowrap" data-testid={`garden-run-water-${z.id}`}>{myRun.delivered_l.toFixed(1)} / {liters(myRun.target_l)}</b></div>
                </div>
              ) : needs && z.rec ? (
                <div className="mt-2 rounded-lg border border-[#f3d48a] bg-[#fffaeb] p-2" data-testid={`garden-card-rec-${z.id}`}>
                  <div className="text-[11px] text-[#78350f]">التوصية: <b>{z.rec.label}</b></div>
                  <div className="mt-1 grid grid-cols-2 gap-1 text-center text-[10px] text-forest">
                    <div className="rounded bg-white px-1 py-1"><Droplets className="mx-auto size-3.5 text-water-deep" /><b className="num block" data-testid={`garden-card-water-${z.id}`}>{liters(z.rec.volume_l)}</b>مياه</div>
                    <div className="rounded bg-white px-1 py-1"><Timer className="mx-auto size-3.5 text-moss" /><b className="num block">{pump ? Math.ceil(z.rec.volume_l / pump.flow_l_min) : "—"} د</b>مدة</div>
                  </div>
                  <Button size="sm" className="mt-2 w-full transition-transform duration-150 active:scale-[0.98]" disabled={!canIrrigate}
                    onClick={() => (z.rec!.action === "review" ? onSelect(z.id) : onIrrigate?.(z.id, z.rec!.volume_l, z.rec!.action))}
                    title={!canIrrigate ? blockReason : undefined} data-testid={`garden-irrigate-${z.id}`}>
                    <Droplets className="size-4" />{z.rec.action === "review" ? "مراجعة قبل التنفيذ" : "تنفيذ الري"}
                  </Button>
                  {!canIrrigate && blockReason && <p className="mt-1 text-[10px] text-moss">{blockReason}</p>}
                </div>
              ) : z.rec ? (
                <div className="mt-2 text-[11px] text-moss" data-testid={`garden-card-rec-${z.id}`}>التوصية: {z.rec.label}</div>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
