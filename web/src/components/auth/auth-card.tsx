import type { ReactNode } from "react";
import { Panel } from "@/components/ui/panel";

export function AuthCard({ title, subtitle, children }: { title: string; subtitle: ReactNode; children: ReactNode }) {
  return (
    <Panel strong className="p-7">
      <h2 className="text-[22px] font-semibold tracking-[-0.02em] text-ink">{title}</h2>
      <p className="mt-1.5 mb-6 text-[13.5px] text-muted">{subtitle}</p>
      {children}
    </Panel>
  );
}

export function Divider({ label }: { label: string }) {
  return (
    <div className="my-5 flex items-center gap-3 text-[11.5px] text-subtle">
      <span className="h-px flex-1 bg-line" />
      {label}
      <span className="h-px flex-1 bg-line" />
    </div>
  );
}

export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger">
      {message}
    </p>
  );
}

/** Only same-site paths: `next` comes from the URL and must not redirect off-site. */
export function safeNext(next: string | null): string {
  return next?.startsWith("/") && !next.startsWith("//") ? next : "/explore";
}
