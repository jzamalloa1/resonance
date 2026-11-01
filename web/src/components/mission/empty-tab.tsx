import type { ReactNode } from "react";

export function EmptyTab({ icon, title, body }: { icon: ReactNode; title: string; body: string }) {
  return (
    <div className="grid h-full place-items-center p-6 text-center">
      <div className="max-w-sm">
        <span className="mx-auto mb-3 grid size-10 place-items-center rounded-xl bg-hover text-subtle [&_svg]:size-5">
          {icon}
        </span>
        <p className="text-[13.5px] font-medium text-ink">{title}</p>
        <p className="mt-1 text-[12.5px] leading-relaxed text-muted">{body}</p>
      </div>
    </div>
  );
}
