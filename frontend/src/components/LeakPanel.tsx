import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import PinDialog from "@/components/PinDialog";
import { apiGet, apiPost, ApiError } from "@/lib/api";
import { fmtTime } from "@/lib/format";
import type { Leak } from "@/lib/types";

const RULES = ["ماء يتدفق والمضخة مطفأة", "تدفق أعلى بكثير من المعتاد أثناء الري", "الماء المصروف أكثر من الكمية المطلوبة"];

export default function LeakPanel() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["leaks"], queryFn: () => apiGet<Leak[]>("/leaks"), refetchInterval: 15000 });
  const [closing, setClosing] = useState<string | null>(null);
  const resolve = useMutation({
    mutationFn: (b: { id: string; pin: string }) => apiPost(`/leaks/${b.id}/resolve`, { pin: b.pin }),
    onSuccess: () => { toast.success("أُغلقت الحادثة"); ["leaks", "alerts", "dashboard"].forEach((k) => qc.invalidateQueries({ queryKey: [k] })); },
    onError: (e) => toast.error(e instanceof ApiError ? String((e.body as { detail?: string })?.detail ?? "خطأ") : "تعذر الاتصال"),
  });
  return (
    <section className="rounded-xl border border-line bg-white p-4" data-testid="leak-panel">
      <h2 className="flex items-center gap-2 font-bold"><ShieldAlert className="size-5 text-[#b91c1c]" />كشف التسرب والتدفق غير الطبيعي</h2>
      <p className="mt-1 text-xs text-moss">يعمل في التشغيل الفعلي فقط على قراءات الجهاز. عند الاكتشاف: تنبيه حرج + أمر إيقاف تلقائي للمضخة.</p>
      <ul className="mt-2 flex flex-wrap gap-1.5 text-[11px]">{RULES.map((r) => <li key={r} className="rounded-full bg-cream px-2.5 py-1">{r}</li>)}</ul>
      <ul className="mt-3 space-y-2">
        {q.data?.length === 0 && <li className="text-sm text-moss" data-testid="leak-empty">لم تُسجَّل أي حادثة تسرب.</li>}
        {q.data?.map((l) => (
          <li key={l.id} className={`rounded-lg border p-2.5 text-xs ${l.resolved ? "border-line bg-cream" : "border-[#fca5a5] bg-[#fef2f2]"}`} data-testid={`leak-item-${l.id}`}>
            <div className="flex items-center justify-between gap-2"><b className="text-sm">{l.title}</b><span>{l.resolved ? "مغلقة" : "نشطة"}</span></div>
            <p className="mt-1">{l.target} — {l.explanation}</p>
            <p className="text-moss">{l.auto_stop ? "أُرسل أمر إيقاف تلقائي للمضخة." : ""}</p>
            <div className="mt-1 flex items-center justify-between"><span className="num text-moss">{fmtTime(l.at)}</span>
              {!l.resolved && <Button size="xs" variant="outline" onClick={() => setClosing(l.id)} data-testid={`leak-resolve-${l.id}`}>تم الفحص — إغلاق</Button>}</div>
          </li>
        ))}
      </ul>
      <PinDialog open={!!closing} title="إغلاق حادثة تسرب" description="أكّد أنك فحصت الأنابيب والصمامات. أدخل رمز التشغيل."
        onClose={() => setClosing(null)} busy={resolve.isPending}
        onConfirm={(pin) => { if (closing) resolve.mutate({ id: closing, pin }); setClosing(null); }} />
    </section>
  );
}
