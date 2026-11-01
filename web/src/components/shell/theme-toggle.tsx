"use client";

import { Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import { Tooltip } from "@/components/ui/tooltip";
import { applyTheme, readThemePreference, resolveTheme } from "@/lib/theme";

export function ThemeToggle() {
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  useEffect(() => {
    setTheme(resolveTheme(readThemePreference()));
    const on = (e: Event) => setTheme((e as CustomEvent<"dark" | "light">).detail);
    window.addEventListener("rs-theme", on);
    return () => window.removeEventListener("rs-theme", on);
  }, []);
  const next = theme === "dark" ? "light" : "dark";
  return (
    <Tooltip content={`Switch to ${next} mode`}>
      <button
        type="button"
        aria-label={`Switch to ${next} mode`}
        onClick={() => applyTheme(next)}
        className="hidden size-8 place-items-center rounded-lg text-muted transition-colors hover:bg-hover hover:text-ink sm:grid"
      >
        {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
      </button>
    </Tooltip>
  );
}
