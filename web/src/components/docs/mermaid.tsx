"use client";

import { Maximize2, X } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@/components/ui/dialog";

/** The page's theme, followed as the user switches it. */
function useTheme(): string {
  const [theme, setTheme] = useState("dark");
  useEffect(() => {
    const root = document.documentElement;
    const read = () => setTheme(root.getAttribute("data-theme") ?? "dark");
    read();
    const watch = new MutationObserver(read);
    watch.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
    return () => watch.disconnect();
  }, []);
  return theme;
}

function token(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

let queue: Promise<unknown> = Promise.resolve();

/**
 * The docs' classDefs fill nodes for the dark theme; in light, their fills
 * and text colors go so the nodes take the theme's (borders and dashes stay).
 */
export function forTheme(code: string, theme: string): string {
  if (theme !== "light") return code;
  return code.replace(/^(\s*classDef\s+\S+\s+)(.*)$/gm, (_, head: string, styles: string) => {
    const kept = styles.split(",").filter((p) => !/^\s*(fill|color)\s*:/.test(p));
    return head + (kept.length ? kept.join(",") : "stroke-width:1px");
  });
}

/**
 * A mermaid diagram from the docs, drawn in the browser in the app's colors
 * (strict security: no HTML, no clicks into scripts). Redrawn when the theme
 * changes; opens full size.
 */
export function Mermaid({ code, title }: { code: string; title?: string }) {
  const theme = useTheme();
  const id = `mmd-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [big, setBig] = useState(false);

  useEffect(() => {
    let live = true;
    // mermaid renders one diagram at a time.
    queue = queue.then(async () => {
      const { default: mermaid } = await import("mermaid");
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: "strict",
        theme: "base",
        fontFamily: "var(--font-geist-sans), ui-sans-serif, system-ui",
        themeVariables: {
          darkMode: theme === "dark",
          background: token("--rs-panel-solid"),
          primaryColor: token("--rs-panel-solid"),
          primaryBorderColor: token("--rs-accent"),
          primaryTextColor: token("--rs-text"),
          secondaryColor: token("--rs-bg-elevated"),
          tertiaryColor: token("--rs-bg-elevated"),
          lineColor: token("--rs-text-subtle"),
          textColor: token("--rs-text"),
          noteBkgColor: token("--rs-bg-elevated"),
          noteTextColor: token("--rs-text"),
          actorBkg: token("--rs-panel-solid"),
          actorBorder: token("--rs-accent"),
          actorTextColor: token("--rs-text"),
          signalColor: token("--rs-text-muted"),
          signalTextColor: token("--rs-text"),
          clusterBkg: token("--rs-bg-elevated"),
          clusterBorder: token("--rs-border-strong"),
          edgeLabelBackground: token("--rs-panel-solid"),
        },
      });
      try {
        const out = await mermaid.render(`${id}-${theme}`, forTheme(code, theme));
        if (live) setSvg(out.svg);
      } catch (e) {
        if (live) setError((e as Error).message.split("\n")[0]);
      }
    });
    return () => {
      live = false;
    };
  }, [code, theme, id]);

  if (error) return <pre className="overflow-x-auto rounded-lg bg-hover p-3 text-[12px] text-danger">{error}</pre>;
  if (!svg) return <div className="h-48 animate-pulse rounded-xl bg-hover" aria-busy="true" />;
  return (
    <figure className="group relative overflow-x-auto rounded-xl border border-line bg-panel-solid p-3">
      <button
        type="button"
        onClick={() => setBig(true)}
        aria-label="Open full size"
        className="absolute top-2 right-2 grid size-7 place-items-center rounded-md bg-hover text-muted opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
      >
        <Maximize2 className="size-3.5" />
      </button>
      <div
        className="mx-auto [&_svg]:mx-auto [&_svg]:h-auto [&_svg]:max-w-full"
        // biome-ignore lint/security/noDangerouslySetInnerHtml: mermaid's own SVG, rendered with securityLevel "strict"
        dangerouslySetInnerHTML={{ __html: svg }}
      />
      <Dialog open={big} onOpenChange={setBig}>
        <DialogContent className="top-[4vh] w-[min(1400px,calc(100vw-32px))]">
          <div className="flex items-center border-b border-line px-4 py-2.5">
            <DialogTitle className="flex-1 text-[13.5px] font-semibold">{title ?? "Diagram"}</DialogTitle>
            <DialogClose className="grid size-7 place-items-center rounded-md text-muted hover:bg-hover">
              <X className="size-4" />
            </DialogClose>
          </div>
          <div
            className="max-h-[84vh] overflow-auto p-4 [&_svg]:h-auto [&_svg]:max-w-none"
            // biome-ignore lint/security/noDangerouslySetInnerHtml: the same sanitized SVG, full size
            dangerouslySetInnerHTML={{ __html: svg }}
          />
        </DialogContent>
      </Dialog>
    </figure>
  );
}
