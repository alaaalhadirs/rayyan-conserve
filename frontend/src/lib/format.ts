import type { ZoneStatus } from "./types";

export const pct = (v: number | null | undefined, d = 1) => (v == null ? "—" : `${(v * 100).toFixed(d)}%`);
export const liters = (v: number | null | undefined, d = 1) => (v == null ? "—" : `${Number(v).toFixed(d).replace(/\.0$/, "")} لتر`);
export const zoneName = (z: string) => (z === "Z01" ? "المنطقة A" : z === "Z02" ? "المنطقة B" : z);
export const fmtTime = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleString("ar", { dateStyle: "medium", timeStyle: "short" }) : "—";
export const fmtDur = (min: number) => {
  if (!isFinite(min) || min < 0) return "—";
  const m = Math.floor(min);
  const s = Math.round((min - m) * 60);
  return m > 0 ? `${m} دقيقة${s ? ` و${s} ثانية` : ""}` : `${s} ثانية`;
};

export const STATUS: Record<ZoneStatus, { label: string; fill: string; soft: string; text: string; ring: string }> = {
  ok: { label: "ضمن النطاق", fill: "#3f8f4f", soft: "#ebf4de", text: "#173f2a", ring: "#287844" },
  amber: { label: "يقترب من الاحتياج", fill: "#c99a2e", soft: "#fef3c7", text: "#78350f", ring: "#b45309" },
  critical: { label: "حرج — يحتاج اهتمامًا", fill: "#b5473a", soft: "#fee2e2", text: "#7f1d1d", ring: "#b91c1c" },
  irrigating: { label: "قيد الري", fill: "#3f8fa6", soft: "#ebf6f9", text: "#0b2a5b", ring: "#1e6b7b" },
  nodata: { label: "لا توجد بيانات", fill: "#9ca3af", soft: "#f3f4f6", text: "#1f2937", ring: "#6b7280" },
};

export const RUN_STATUS: Record<string, string> = {
  ready: "جاهز للتنفيذ", awaiting_device: "بانتظار استجابة الجهاز", running: "قيد التنفيذ", stopped: "متوقف",
  completed: "مكتمل", leak_stopped: "أُوقف تلقائيًا (تسرب)", awaiting_verification: "بانتظار التحقق", verified: "تم التحقق", failed: "تعذر التنفيذ",
  emergency_stopped: "إيقاف طارئ",
};
