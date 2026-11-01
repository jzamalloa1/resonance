import { ThumbsUp } from "lucide-react";
import type { Metadata } from "next";
import { ComingSoon } from "@/components/page/coming-soon";

export const metadata: Metadata = { title: "Feedback" };

export default function FeedbackPage() {
  return (
    <ComingSoon
      title="Feedback"
      description="How well the agent is doing, from your ratings on its answers, areas, doctors and reports."
      icon={ThumbsUp}
      phase="Phase 5"
      features={[
        "Thumbs up or down with a reason on any answer, area, doctor, tile or report section",
        "Every rating attached to the run's trace in LangSmith",
        "Agent quality over time, by question type and model",
      ]}
    />
  );
}
