import { BookOpen, Workflow } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/utils";

const PAGES = [
  { href: "/how-it-works", label: "How it works", icon: Workflow },
  { href: "/skills", label: "Skills", icon: BookOpen },
] as const;

/** How it works and Skills: the two pages about the agent, each a tab away from the other. */
export function AboutTabs({ current }: { current: (typeof PAGES)[number]["href"] }) {
  return (
    <nav aria-label="About the agent" className="flex rounded-lg bg-hover p-0.5 text-[12.5px]">
      {PAGES.map(({ href, label, icon: Icon }) => (
        <Link
          key={href}
          href={href}
          aria-current={href === current ? "page" : undefined}
          className={cn(
            "flex items-center gap-1.5 rounded-md px-2.5 py-1 transition-colors",
            href === current ? "bg-bg-elevated text-ink shadow-sm" : "text-muted hover:text-ink",
          )}
        >
          <Icon className="size-3.5" />
          {label}
        </Link>
      ))}
    </nav>
  );
}
