import type { Metadata } from "next";
import { MemoriesView } from "@/components/memories/memories-view";
import { PageFrame } from "@/components/page/page-frame";

export const metadata: Metadata = { title: "Memories" };

export default function MemoriesPage() {
  return (
    <PageFrame
      title="Memories"
      description="What Resonance knows about you and your brand, and the rules it must never break. Only you save them: from a “Remember this?” card, a rating, or here."
    >
      <MemoriesView />
    </PageFrame>
  );
}
