import catalog from "@/lib/generated/sources.json";
import { cn } from "@/lib/utils";

export interface SourceRef {
  id: string;
  name: string;
  publisher?: string;
  vintage?: string;
}

const CATALOG = catalog as Record<string, SourceRef>;

/** Our own pseudo-source: the team's uploads. */
const BRAND: SourceRef = {
  id: "brand",
  name: "Brand data from your data room",
  publisher: "Your team",
  vintage: "latest upload",
};

/** Catalog ids (or already-resolved records) → the records chips show. */
export function resolveSources(sources: ReadonlyArray<string | SourceRef> | undefined | null): SourceRef[] {
  const out: SourceRef[] = [];
  for (const s of sources ?? []) {
    const ref = typeof s === "string" ? (CATALOG[s] ?? (s === "brand" ? BRAND : { id: s, name: s })) : s;
    if (!out.some((o) => o.id === ref.id)) out.push(ref);
  }
  return out;
}

/** Provenance: one chip per dataset, "publisher · vintage", the full name on hover. */
export function SourceChips({
  sources,
  className,
}: {
  sources: ReadonlyArray<string | SourceRef> | undefined | null;
  className?: string;
}) {
  const refs = resolveSources(sources);
  if (!refs.length) return null;
  return (
    <div className={cn("flex flex-wrap gap-1", className)}>
      {refs.map((s) => (
        <span key={s.id} className="rounded-full bg-hover px-2 py-0.5 text-[10px] text-subtle" title={s.name}>
          {s.publisher ? `${s.publisher} · ${s.vintage ?? ""}` : s.name}
        </span>
      ))}
    </div>
  );
}
