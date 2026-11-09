"use client";

import { useLayoutEffect, useState } from "react";
import { setPrintPass } from "@/lib/geo/data";
import { shown } from "@/lib/reports/draft";
import type { Report } from "@/lib/reports/types";
import { ReadyProvider } from "./figures";
import { ReportDocument } from "./report-document";

/**
 * The report on paper: light, at the printable width of a Letter page, so the
 * PDF lays out exactly as the page drew (nothing reflows, maps don't redraw).
 * Once every figure has drawn it sets `window.__reportReady` for the export
 * browser, or prints itself when opened with `?print=1`.
 */
export function PrintFrame({
  report,
  token,
  mask,
  autoPrint,
}: {
  report: Report;
  token: string | null;
  mask: boolean;
  autoPrint: boolean;
}) {
  // Before any figure fetches: the export browser's reads carry the pass.
  setPrintPass(token);
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.setAttribute("data-theme", "light");
    root.classList.remove("dark");
    // Paper is white to the edge: the app's tinted body would show as a hairline beside it.
    document.body.style.background = "#fff";
    window.dispatchEvent(new CustomEvent("rs-theme", { detail: "light" }));
  }, []);
  return (
    <ReadyProvider
      onReady={() => {
        void document.fonts.ready.then(() => {
          (window as { __reportReady?: boolean }).__reportReady = true;
          setReady(true);
          if (autoPrint) setTimeout(() => window.print(), 300);
        });
      }}
    >
      <div className="min-h-dvh bg-[#e9eaf0] py-6 print:bg-white print:py-0">
        <div
          data-ready={ready ? "1" : "0"}
          className="mx-auto w-full max-w-[7.4in] bg-white text-ink shadow-xl print:shadow-none"
        >
          <ReportDocument report={shown(report)} print mask={mask} />
        </div>
      </div>
    </ReadyProvider>
  );
}
