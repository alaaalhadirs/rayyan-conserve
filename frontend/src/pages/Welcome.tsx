import { ArrowLeft, Droplets, Leaf, Sparkles } from "lucide-react";
import { Link } from "react-router-dom";

export default function Welcome() {
  return (
    <main dir="rtl" className="relative flex min-h-screen items-center justify-center overflow-hidden bg-forest px-5 py-16 text-cream">
      <div className="pointer-events-none absolute -left-28 top-12 size-96 rounded-full bg-leaf/20 blur-3xl" />
      <div className="pointer-events-none absolute -right-24 bottom-0 size-96 rounded-full bg-water/20 blur-3xl" />
      <div className="relative z-10 mx-auto max-w-4xl text-center">
        <div className="mx-auto mb-8 flex size-20 items-center justify-center rounded-3xl border border-cream/20 bg-white/10 shadow-xl">
          <Droplets className="size-10 text-water-soft" aria-hidden="true" />
        </div>
        <p className="mb-5 text-sm font-semibold tracking-wider text-water-soft">نحو مستقبل أكثر استدامة</p>
        <h1 className="text-4xl font-extrabold leading-tight sm:text-6xl">ماذا لو كانت الأرض تعرف متى ترتوي؟</h1>
        <h2 className="mt-6 text-2xl font-semibold text-water-soft sm:text-3xl">مع ريّان، أصبح ذلك ممكنًا.</h2>
        <p className="mx-auto mt-7 max-w-2xl text-lg leading-loose text-cream/85">
          تجربة ذكية تجمع بين الطبيعة والبيانات والذكاء الاصطناعي، لتمنح الأرض ما تحتاجه من الماء، في الوقت المناسب.
        </p>
        <Link to="/dashboard" className="mt-10 inline-flex items-center gap-3 rounded-2xl bg-cream px-8 py-4 text-lg font-bold text-forest shadow-xl transition-transform hover:scale-[1.02] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-cream" data-testid="welcome-start">
          ابدأ تجربة ريّان <ArrowLeft className="size-5" />
        </Link>
        <p className="mt-5 text-sm text-cream/70">تبدأ التجربة بلوحة التشغيل. تشغيل المضخة الفعلي يخضع لإعدادات السلامة.</p>
        <div className="mt-16 flex flex-wrap items-center justify-center gap-6 text-sm text-cream/80">
          <span className="inline-flex items-center gap-2"><Sparkles className="size-4" />ذكاء</span>
          <span className="inline-flex items-center gap-2"><Droplets className="size-4" />كفاءة</span>
          <span className="inline-flex items-center gap-2"><Leaf className="size-4" />استدامة ومسؤولية</span>
        </div>
      </div>
    </main>
  );
}
