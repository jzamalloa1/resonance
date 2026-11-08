"use client";

import { ReportText } from "@/components/reports/report-document";
import { Mermaid } from "./mermaid";

const NO_REFS = new Map<string, number>();

/**
 * A document from the repo (a skill, an architecture doc): markdown in the
 * report's subset, with its tables and code kept as they are and its mermaid
 * diagrams drawn.
 */
export function DocText({ markdown }: { markdown: string }) {
  const parts: { kind: "text" | "table" | "code" | "mermaid"; lines: string[] }[] = [];
  let fence: "code" | "mermaid" | null = null;
  for (const line of markdown.split("\n")) {
    if (line.trim().startsWith("```")) {
      fence = fence ? null : line.trim() === "```mermaid" ? "mermaid" : "code";
      if (fence) parts.push({ kind: fence, lines: [] });
      continue;
    }
    const kind = fence ?? (line.trim().startsWith("|") ? "table" : "text");
    const last = parts.at(-1);
    if (last?.kind === kind) last.lines.push(line);
    else parts.push({ kind, lines: [line] });
  }
  return (
    <div className="space-y-3">
      {parts.map((part, i) => {
        const key = `${part.kind}-${i}`;
        if (part.kind === "mermaid") return <Mermaid key={key} code={part.lines.join("\n")} />;
        if (part.kind === "code")
          return (
            <pre key={key} className="overflow-x-auto rounded-lg bg-hover p-3 font-mono text-[12px] leading-relaxed">
              {part.lines.join("\n")}
            </pre>
          );
        if (part.kind === "table") {
          const rows = part.lines
            .filter((l) => !/^\s*\|[\s:|-]+\|\s*$/.test(l))
            .map((l) =>
              l
                .trim()
                .replace(/^\||\|$/g, "")
                .split("|")
                .map((c) => c.trim()),
            );
          const [head, ...body] = rows;
          return (
            <div key={key} className="overflow-x-auto rounded-lg border border-line">
              <table className="w-full text-left text-[12.5px]">
                <thead className="bg-hover text-subtle">
                  <tr>
                    {head?.map((c, j) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: table cells in a fixed order
                      <th key={j} className="px-2.5 py-1.5 font-medium">
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {body.map((row, r) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: table rows in a fixed order
                    <tr key={r} className="border-t border-line">
                      {row.map((c, j) => (
                        // biome-ignore lint/suspicious/noArrayIndexKey: table cells in a fixed order
                        <td key={j} className="px-2.5 py-1.5 align-top text-ink/90">
                          {c.replace(/`/g, "")}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        return <ReportText key={key} markdown={part.lines.join("\n")} refs={NO_REFS} className="text-[13.5px]" />;
      })}
    </div>
  );
}
