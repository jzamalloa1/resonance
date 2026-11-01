"use client";

import { motion } from "motion/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogoMark } from "@/components/brand/logo";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { isActive, NAV, NAV_FOOTER, type NavItem } from "./nav";

/** The left rail (from md up): icons with tooltips, an aurora bar on the active page. */
export function Rail() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Main"
      className="relative z-40 hidden w-[60px] shrink-0 flex-col items-center border-r border-line bg-bg-elevated/80 py-3 backdrop-blur-xl md:flex"
    >
      <Link href="/explore" className="mb-4 grid size-10 place-items-center rounded-xl" aria-label="Resonance home">
        <LogoMark className="size-8" />
      </Link>
      <div className="flex flex-1 flex-col items-center gap-1">
        {NAV.map((item) => (
          <RailLink key={item.href} item={item} active={isActive(pathname, item.href)} />
        ))}
      </div>
      <div className="flex flex-col items-center gap-1">
        {NAV_FOOTER.map((item) => (
          <RailLink key={item.href} item={item} active={isActive(pathname, item.href)} />
        ))}
      </div>
    </nav>
  );
}

function RailLink({ item, active }: { item: NavItem; active: boolean }) {
  const Icon = item.icon;
  return (
    <Tooltip content={item.soon ? `${item.label} · coming soon` : item.label} side="right">
      <Link
        href={item.href}
        aria-label={item.label}
        aria-current={active ? "page" : undefined}
        className={cn(
          "relative grid size-10 place-items-center rounded-xl text-subtle transition-colors hover:bg-hover hover:text-ink",
          active && "bg-active text-ink",
        )}
      >
        {active ? (
          <motion.span
            layoutId="rail-active"
            className="bg-aurora absolute top-2 -left-[10px] h-6 w-[3px] rounded-r-full"
            transition={{ type: "spring", stiffness: 500, damping: 40 }}
          />
        ) : null}
        <Icon className="size-[18px]" strokeWidth={1.75} />
        {item.soon ? <span className="absolute top-2 right-2 size-1.5 rounded-full bg-line-strong" /> : null}
      </Link>
    </Tooltip>
  );
}
