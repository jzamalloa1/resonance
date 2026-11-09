"use client";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DocText } from "./doc-text";

/** The architecture docs as tabs: each doc's text, tables and diagrams. */
export function ArchitectureView({ docs }: { docs: { id: string; label: string; title: string; markdown: string }[] }) {
  if (!docs.length) return <p className="text-[13px] text-subtle">The architecture docs aren’t in this checkout.</p>;
  return (
    <Tabs defaultValue={docs[0].id} className="space-y-4">
      <TabsList className="max-w-full overflow-x-auto">
        {docs.map((d) => (
          <TabsTrigger key={d.id} value={d.id}>
            {d.label}
          </TabsTrigger>
        ))}
      </TabsList>
      {docs.map((d) => (
        <TabsContent key={d.id} value={d.id}>
          <article className="glass min-w-0 rounded-2xl p-5 sm:p-6">
            <h2 className="mb-4 text-[18px] font-semibold tracking-tight">{d.title}</h2>
            <DocText markdown={d.markdown} />
          </article>
        </TabsContent>
      ))}
    </Tabs>
  );
}
