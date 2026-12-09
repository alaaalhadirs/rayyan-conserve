import type { ReactNode } from "react";
import { NavLink } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { BookOpen, BrainCircuit, Sparkles, Cpu, FileBarChart, LayoutDashboard, Settings } from "lucide-react";
import { Toaster } from "@/components/ui/sonner";
import Assistant from "@/components/Assistant";
import { apiGet } from "@/lib/api";
import { pct } from "@/lib/format";
import type { Dashboard, Settings as S } from "@/lib/types";

const LOGO = "https://customer-assets-agu9un31.emergentagent.net/job_c700767a-1159-4904-b335-5db1ed4ca0b0/artifacts/70406d6229c248d7_Corrected%20RAYYAN%20logo%20wordmark.png";
const NAV = [
  { to: "/dashboard", label: "لوحة التشغيل", icon: LayoutDashboard, id: "home" },
  { to: "/agent", label: "العامل الذكي", icon: Sparkles, id: "agent" },
  { to: "/memory", label: "ذاكرة النظام", icon: BookOpen, id: "memory" },
  { to: "/reports", label: "التقارير", icon: FileBarChart, id: "reports" },
  { to: "/model", label: "النموذج", icon: BrainCircuit, id: "model" },
  { to: "/devices", label: "الأجهزة والحساسات", icon: Cpu, id: "devices" },
  { to: "/settings", label: "الإعدادات", icon: Settings, id: "settings" },
];

export default function AppShell({ children }: { children: ReactNode }) {
  const settings = useQuery({ queryKey: ["settings"], queryFn: () => apiGet<S>("/settings") });
  const mode = settings.data?.mode;
  const dash = useQuery({ queryKey: ["dashboard"], queryFn: () => apiGet<Dashboard>("/dashboard"), refetchInterval: 15000 });
  return (
    <div dir="rtl" className="min-h-screen bg-cream text-forest lg:flex">
      <aside className="border-line lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-64 lg:shrink-0 lg:flex-col lg:border-l lg:p-4" data-testid="sidebar">
        <div className="hidden rounded-2xl border border-line bg-white px-4 py-5 text-center lg:block">
          <img src={LOGO} alt="RAYYAN ريّان" className="mx-auto h-24 w-auto" />
          <p className="mt-2 text-xs text-moss">الري الذكي للمسطحات الخضراء</p>
        </div>
        <nav className="flex gap-1 overflow-x-auto bg-white p-2 lg:mt-5 lg:flex-col lg:overflow-visible lg:bg-transparent lg:p-0">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === "/dashboard"} data-testid={`nav-${n.id}`}
              className={({ isActive }) => `flex shrink-0 items-center gap-3 rounded-xl px-4 py-2.5 text-[15px] font-medium transition-colors duration-150 ${isActive ? "border-l-4 border-leaf bg-meadow text-forest" : "text-forest/90 hover:bg-white"}`}>
              <n.icon className="size-5 text-moss" /> {n.label}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto hidden rounded-2xl bg-meadow p-4 lg:block" data-testid="sidebar-moisture">
          <p className="text-xs font-bold text-forest">رطوبة التربة الآن {mode === "simulation" ? "(محاكاة)" : ""}</p>
          {dash.data?.zones.map((z) => (
            <div key={z.id} className="mt-2 flex items-center justify-between text-sm"><span>{z.name}</span><span className="num font-medium text-leaf-deep">{pct(z.state?.pre_vwc ?? null)}</span></div>
          ))}
        </div>
      </aside>
      <div className="min-w-0 flex-1 p-3 lg:p-5">
        <header className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-white px-5 py-3">
          <span className="text-lg font-extrabold text-forest">ريّان</span>
          <span className={`rounded-full px-3 py-1 text-xs font-medium ${mode === "live" ? "bg-[#fee2e2] text-[#7f1d1d]" : "bg-water-soft text-navy"}`} data-testid="mode-badge">
            ● {mode === "live" ? "وضع التشغيل الفعلي" : mode === "simulation" ? "وضع المحاكاة — لا أوامر للعتاد" : "…"}
          </span>
          <span className={`rounded-full px-3 py-1 text-xs font-medium ${dash.data?.device.connected ? "bg-meadow text-forest" : "bg-earth-soft text-[#6b583e]"}`} data-testid="device-badge">
            {dash.data?.device.connected ? "الجهاز متصل" : "الجهاز غير متصل"}
          </span>
        </header>
        <main className="mx-auto max-w-[1400px] pt-4">{children}</main>
      </div>
      <Assistant />
      <Toaster richColors />
    </div>
  );
}
