import { Suspense } from "react";
import { RedirectIfSignedIn } from "@/components/auth/redirect-if-signed-in";
import { Wordmark } from "@/components/brand/logo";

/** Sign-in and sign-up: the aurora, a short pitch, and one glass card. */
export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="relative grid min-h-dvh overflow-hidden bg-bg lg:grid-cols-[1.1fr_1fr]">
      <div className="aurora-backdrop">
        <span />
      </div>
      <div className="grid-dots pointer-events-none absolute inset-0 opacity-[0.35] [mask-image:radial-gradient(ellipse_at_30%_40%,black,transparent_70%)]" />
      <Suspense fallback={null}>
        <RedirectIfSignedIn />
      </Suspense>

      <aside className="relative hidden flex-col justify-between p-12 lg:flex">
        <Wordmark />
        <div className="max-w-md">
          <p className="mb-4 text-[13px] font-medium uppercase tracking-[0.14em] text-accent-2">
            Patient outreach intelligence
          </p>
          <h1 className="text-[44px] leading-[1.05] font-semibold tracking-[-0.035em] text-ink">
            Find where your brand <span className="text-aurora">resonates</span> next.
          </h1>
          <p className="mt-5 text-[15px] leading-relaxed text-muted">
            Bring your latest brand data and field insights. Resonance explains why the drug works where it does, finds
            the high-need areas and doctors it hasn't reached yet, and shows every step of its work while it does.
          </p>
        </div>
        <p className="text-xs text-subtle">
          Synthetic brand data · public CMS, CDC and Census sources · not medical advice
        </p>
      </aside>

      <main className="relative flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-[400px]">
          <div className="mb-8 flex justify-center lg:hidden">
            <Wordmark />
          </div>
          {children}
        </div>
      </main>
    </div>
  );
}
