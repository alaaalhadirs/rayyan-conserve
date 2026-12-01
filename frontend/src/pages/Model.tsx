import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis } from "recharts";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { apiGet } from "@/lib/api";
import type { ModelInfo, ModelValidation } from "@/lib/types";

const f4 = (v: number) => v.toFixed(4);

export default function Model() {
  const info = useQuery({ queryKey: ["model-info"], queryFn: () => apiGet<ModelInfo>("/model/info") });
  const val = useQuery({ queryKey: ["model-validation"], queryFn: () => apiGet<ModelValidation>("/model/validation") });
  const [tab, setTab] = useState("simple");
  const i = info.data;
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">نموذج ريّان</h1>
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="simple" data-testid="model-tab-simple">عرض مبسط</TabsTrigger>
          <TabsTrigger value="advanced" data-testid="model-tab-advanced">عرض تقني متقدم</TabsTrigger>
        </TabsList>
        <TabsContent value="simple" className="pt-3">
          {i ? (
            <section className="space-y-3 rounded-xl border border-line bg-white p-5 text-sm" data-testid="model-simple">
              <p><b>الغرض:</b> {i.purpose}</p>
              <div className="grid gap-3 sm:grid-cols-4">
                <div><div className="text-xs text-moss">الحالة</div><div className="font-bold text-leaf" data-testid="model-status">محمّل ويعمل</div></div>
                <div><div className="text-xs text-moss">الإصدار</div><div className="text-xs">{i.version}</div></div>
                <div><div className="text-xs text-moss">أفق التنبؤ</div><div className="num">{i.horizon_min} دقيقة</div></div>
                <div><div className="text-xs text-moss">مصدر البيانات</div><div className="text-xs">بيانات محاكاة 2024–2025 (ليست ميدانية)</div></div>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-lg bg-cream p-3"><div className="text-xs text-moss">R² على قسم الاختبار (محاكاة)</div><div className="num text-lg" data-testid="model-r2">{i.test_metrics.r2.toFixed(3)}</div></div>
                <div className="rounded-lg bg-cream p-3"><div className="text-xs text-moss">متوسط الخطأ المطلق MAE</div><div className="num text-lg">{(i.test_metrics.mae * 100).toFixed(2)}% رطوبة</div></div>
                <div className="rounded-lg bg-cream p-3"><div className="text-xs text-moss">مقارنة: نموذج المتوسط MAE</div><div className="num text-lg">{(i.baseline_mean_metrics.mae * 100).toFixed(2)}%</div></div>
              </div>
              <div>
                <b>القيود الحالية:</b>
                <ul className="mt-1 list-disc space-y-1 pr-5 text-xs" data-testid="model-limitations">{i.limitations.map((l) => <li key={l}>{l}</li>)}</ul>
              </div>
            </section>
          ) : <div className="h-40 animate-pulse rounded-xl bg-white" />}
        </TabsContent>
        <TabsContent value="advanced" className="space-y-4 pt-3" data-testid="model-advanced">
          {i && (
            <section className="grid gap-4 rounded-xl border border-line bg-white p-5 text-xs lg:grid-cols-2">
              <div className="space-y-1">
                <p><b>البنية:</b> {i.model_type} — <span className="num">{JSON.stringify(i.hyperparameters)}</span> · sklearn <span className="num">{i.sklearn_version}</span></p>
                <p><b>الهدف:</b> <span className="num">{i.target}</span> (تغير الرطوبة الحجمية) · <b>عدد المدخلات:</b> <span className="num">{i.n_features}</span></p>
                <p><b>التقسيم:</b> {Object.entries(i.split_counts).map(([k, v]) => `${k}: ${v}`).join(" · ")}</p>
                <p><b>الفترات:</b> {Object.entries(i.split_periods).map(([k, v]) => `${k}: ${v[0].slice(0, 10)} → ${v[1].slice(0, 10)}`).join(" | ")}</p>
                <p><b>R² تحقق (اختيار النموذج):</b> <span className="num">{i.validation_r2_selection_model.toFixed(3)}</span> · <b>اختبار:</b> R² <span className="num">{i.test_metrics.r2.toFixed(3)}</span> · MAE <span className="num">{f4(i.test_metrics.mae)}</span> · RMSE <span className="num">{f4(i.test_metrics.rmse)}</span></p>
                <p><b>التدقيق:</b> تكرار صفوف بين الأقسام = <span className="num">{String(i.audit.duplicate_feature_rows_across_splits)}</span>، تقسيم زمني، أعمدة ما بعد القرار محذوفة (منع تسرب الهدف).</p>
                <p><b>الملف:</b> <span className="num">{i.artifact}</span></p>
                <p className="text-moss">{val.data?.method}</p>
              </div>
              <div className="max-h-72 overflow-y-auto">
                <table className="w-full text-center">
                  <thead className="sticky top-0 bg-white text-moss"><tr><th className="text-right">المدخل</th><th>نطاق التدريب</th><th>الأهمية</th></tr></thead>
                  <tbody className="num">
                    {i.feature_importance.map((fi) => (
                      <tr key={fi.feature} className="border-t border-line"><td className="text-right">{fi.feature}</td>
                        <td>{i.training_ranges[fi.feature].map((x) => +x.toFixed(4)).join(" – ")}</td><td>{fi.importance.toFixed(3)}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
          {val.data && (
            <section className="grid gap-4 lg:grid-cols-2">
              <div className="rounded-xl border border-line bg-white p-4">
                <h3 className="mb-2 text-sm font-bold">الفعلي مقابل المتنبأ (قسم الاختبار، {val.data.points.length} سجل)</h3>
                <div className="h-64" data-testid="model-scatter">
                  <ResponsiveContainer>
                    <ScatterChart>
                      <CartesianGrid stroke="#e2e8d8" />
                      <XAxis type="number" dataKey="actual" name="فعلي" tick={{ fontSize: 10 }} domain={[-0.01, 0.035]} />
                      <YAxis type="number" dataKey="predicted" name="متنبأ" tick={{ fontSize: 10 }} domain={[-0.01, 0.035]} width={44} />
                      <Tooltip />
                      <ReferenceLine segment={[{ x: -0.01, y: -0.01 }, { x: 0.035, y: 0.035 }]} stroke="#b45309" strokeDasharray="4 4" />
                      <Scatter data={val.data.points} fill="#1e6b7b" fillOpacity={0.6} />
                    </ScatterChart>
                  </ResponsiveContainer>
                </div>
              </div>
              <div className="rounded-xl border border-line bg-white p-4">
                <h3 className="mb-2 text-sm font-bold">توزيع البواقي (الفعلي − المتنبأ)</h3>
                <div className="h-64" data-testid="model-residuals">
                  <ResponsiveContainer>
                    <BarChart data={val.data.residual_hist}>
                      <CartesianGrid stroke="#e2e8d8" />
                      <XAxis dataKey="bin" tick={{ fontSize: 9 }} tickFormatter={(v: number) => v.toFixed(3)} />
                      <YAxis tick={{ fontSize: 10 }} width={30} />
                      <Tooltip />
                      <Bar dataKey="count" fill="#287844" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </section>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
