"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { isActive, NAV, NAV_FOOTER } from "./nav";

/** Phone widths: the rail becomes a bottom tab bar. */
export function MobileNav() {
  const pathname = usePathname();
  const items = [...NAV, ...NAV_FOOTER].filter((i) => i.mobile);
  return (
    <nav
      aria-label="Main"
      className="glass-strong fixed inset-x-3 bottom-3 z-40 flex h-14 items-center justify-around rounded-2xl pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      {items.map((item) => {
        const Icon = item.icon;
        const active = isActive(pathname, item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex flex-col items-center gap-0.5 rounded-xl px-3 py-1 text-[10.5px] font-medium text-subtle",
              active && "text-ink",
            )}
          >
            <Icon className={cn("size-5", active && "text-accent-strong")} strokeWidth={1.75} />
            {item.label.split(" ")[0]}
          </Link>
        );
      })}
    </nav>
  );
}
