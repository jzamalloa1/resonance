import { Check, type LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { PageFrame } from "./page-frame";

/** A page whose features land in a later phase: what it will do, and when. */
export function ComingSoon({
  title,
  description,
  icon: Icon,
  phase,
  features,
}: {
  title: string;
  description: string;
  icon: LucideIcon;
  phase: string;
  features: string[];
}) {
  return (
    <PageFrame title={title} description={description} actions={<Badge tone="accent">{phase}</Badge>}>
      <div className="glass grid gap-8 rounded-panel p-6 md:grid-cols-[auto_1fr] md:p-8">
        <div className="relative grid size-20 place-items-center">
          <span className="bg-aurora absolute inset-0 rounded-3xl opacity-25 blur-xl" />
          <span className="relative grid size-20 place-items-center rounded-3xl border border-line bg-panel-solid text-accent-strong">
            <Icon className="size-8" strokeWidth={1.5} />
          </span>
        </div>
        <div>
          <p className="mb-3 text-[13px] font-medium text-subtle">What arrives here</p>
          <ul className="space-y-2.5">
            {features.map((f) => (
              <li key={f} className="flex gap-2.5 text-[14px] leading-relaxed text-ink">
                <Check className="mt-1 size-4 shrink-0 text-accent-2" />
                {f}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </PageFrame>
  );
}
