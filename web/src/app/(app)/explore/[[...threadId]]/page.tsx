import type { Metadata } from "next";
import { ExploreView } from "@/components/explore/explore-view";

export const metadata: Metadata = { title: "Explore" };

/** The map stage, the chat dock and Mission Control. The open thread lives in AppShell. */
export default function ExplorePage() {
  return <ExploreView />;
}
