"use client";

import { Cloud, HardDrive, Monitor, Moon, Rabbit, Sun, Telescope } from "lucide-react";
import { useEffect, useState } from "react";
import { Segmented } from "@/components/ui/segmented";
import { type RunnerMode, useShell } from "@/lib/shell";
import { applyTheme, readThemePreference, type ThemePreference } from "@/lib/theme";

function Row({ label, hint, children }: { label: string; hint: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2 py-3 first:pt-0 last:pb-0">
      <div className="min-w-0 flex-1">
        <p className="text-[13.5px] font-medium text-ink">{label}</p>
        <p className="text-[12.5px] text-muted">{hint}</p>
      </div>
      {children}
    </div>
  );
}

export function Preferences() {
  const shell = useShell();
  const [theme, setTheme] = useState<ThemePreference>("dark");
  useEffect(() => setTheme(readThemePreference()), []);
  return (
    <div className="divide-y divide-line">
      <Row label="Theme" hint="Midnight Aurora is dark-first; light mode is fully designed too.">
        <Segmented
          aria-label="Theme"
          value={theme}
          onChange={(v) => {
            setTheme(v);
            applyTheme(v);
          }}
          options={[
            {
              value: "dark",
              label: (
                <>
                  <Moon />
                  Dark
                </>
              ),
            },
            {
              value: "light",
              label: (
                <>
                  <Sun />
                  Light
                </>
              ),
            },
            {
              value: "system",
              label: (
                <>
                  <Monitor />
                  System
                </>
              ),
            },
          ]}
        />
      </Row>
      <Row label="Analysis depth" hint="Quick: Claude Sonnet leads, fast and cheap. Deep: Claude Opus leads, thorough.">
        <Segmented
          aria-label="Analysis depth"
          value={shell.depth}
          onChange={shell.setDepth}
          options={[
            {
              value: "quick",
              label: (
                <>
                  <Rabbit />
                  Quick
                </>
              ),
            },
            {
              value: "deep",
              label: (
                <>
                  <Telescope />
                  Deep
                </>
              ),
            },
          ]}
        />
      </Row>
      <Row
        label="Engine"
        hint={
          shell.intelligenceAvailable
            ? "Local streams straight from your agent server; Intelligence adds CopilotKit's hosted threads and realtime."
            : "CopilotKit Intelligence needs INTELLIGENCE_API_KEY on the server."
        }
      >
        <Segmented<RunnerMode>
          aria-label="Engine"
          value={shell.runner}
          onChange={(v) => (v === "intelligence" && !shell.intelligenceAvailable ? undefined : shell.setRunner(v))}
          options={[
            {
              value: "local",
              label: (
                <>
                  <HardDrive />
                  Local
                </>
              ),
            },
            {
              value: "intelligence",
              label: (
                <>
                  <Cloud />
                  Intelligence
                </>
              ),
            },
          ]}
        />
      </Row>
    </div>
  );
}
