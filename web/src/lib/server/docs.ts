import "server-only";

import fs from "node:fs/promises";
import path from "node:path";

/**
 * The architecture docs (docs/architecture/), read from the repo for the How
 * it works page: the same files `make mermaid` validates, so the page shows
 * what the code ships with.
 */

const ROOT = process.env.RESONANCE_DOCS ?? path.resolve(process.cwd(), "..", "docs", "architecture");

export const ARCHITECTURE = [
  { id: "system-overview", label: "System" },
  { id: "agent-workflow", label: "Agent" },
  { id: "ui-workflow", label: "Interface" },
  { id: "query-lifecycle", label: "A question, start to finish" },
] as const;

export interface ArchitectureDoc {
  id: string;
  label: string;
  title: string;
  markdown: string;
}

export async function architectureDocs(): Promise<ArchitectureDoc[]> {
  const docs = await Promise.all(
    ARCHITECTURE.map(async ({ id, label }): Promise<ArchitectureDoc | null> => {
      try {
        const raw = await fs.readFile(
          /*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ ROOT, `${id}.md`),
          "utf8",
        );
        const title = raw.match(/^#\s+(.+)$/m)?.[1]?.trim() ?? label;
        return { id, label, title, markdown: raw.replace(/^#\s+.+\n/, "").trim() };
      } catch {
        return null;
      }
    }),
  );
  return docs.filter((d): d is ArchitectureDoc => d !== null);
}
