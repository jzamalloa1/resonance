import { BrainCircuit } from "lucide-react";
import type { Metadata } from "next";
import { ComingSoon } from "@/components/page/coming-soon";

export const metadata: Metadata = { title: "Memories" };

export default function MemoriesPage() {
  return (
    <ComingSoon
      title="Memories"
      description="What Resonance knows about you and your brand, and the rules it must never break."
      icon={BrainCircuit}
      phase="Phase 5"
      features={[
        '"Remember: our label is adults 18+" becomes a hard constraint on every score',
        "Facts and preferences carried into every new analysis",
        "Saved only when you say so; edit or delete any of them here",
      ]}
    />
  );
}
