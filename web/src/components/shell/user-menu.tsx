"use client";

import { Cloud, HardDrive, LogOut, Monitor, Moon, Palette, Settings, ShieldCheck, Sun } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { authClient } from "@/lib/auth-client";
import { type RunnerMode, useShell } from "@/lib/shell";
import { applyTheme, readThemePreference, type ThemePreference } from "@/lib/theme";

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? (parts.at(-1)?.[0] ?? "") : "")).toUpperCase() || "?";
}

export function UserMenu() {
  const shell = useShell();
  const router = useRouter();
  const [theme, setTheme] = useState<ThemePreference>("dark");
  useEffect(() => setTheme(readThemePreference()), []);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Account"
        className="bg-aurora grid size-8 shrink-0 place-items-center rounded-full text-[11.5px] font-semibold text-white outline-none ring-offset-2 ring-offset-bg focus-visible:ring-2 focus-visible:ring-accent"
      >
        {initials(shell.user.name)}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <div className="px-2.5 py-2">
          <p className="truncate text-[13px] font-medium">{shell.user.name}</p>
          <p className="truncate text-xs text-subtle">{shell.user.email}</p>
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuLabel>Engine</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={shell.runner} onValueChange={(v) => shell.setRunner(v as RunnerMode)}>
          <DropdownMenuRadioItem value="local">
            <HardDrive /> Local runner
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="intelligence" disabled={!shell.intelligenceAvailable}>
            <Cloud /> CopilotKit Intelligence
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuLabel>Theme</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={theme}
          onValueChange={(v) => {
            setTheme(v as ThemePreference);
            applyTheme(v as ThemePreference);
          }}
        >
          <DropdownMenuRadioItem value="dark">
            <Moon /> Dark
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="light">
            <Sun /> Light
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="system">
            <Monitor /> Match system
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => router.push("/settings")}>
          <Settings /> Settings & passkeys
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => router.push("/audit")}>
          <ShieldCheck /> Audit log
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => router.push("/styleboard")}>
          <Palette /> Style board
          <span className="ml-auto text-[11px] text-subtle">design system</span>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={async () => {
            await authClient.signOut();
            router.replace("/login");
            router.refresh();
          }}
        >
          <LogOut /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
