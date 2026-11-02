"use client";

import { Suspense, useEffect, useState } from "react";
import { MissionControl } from "@/components/mission/mission-control";
import { useShell } from "@/lib/shell";
import { Basemap } from "./basemap";
import { ChatDock } from "./chat-dock";
import { DropTarget } from "./drop-target";

/**
 * Explore: the full-bleed map under the glass command bar, the chat dock on
 * the right and Mission Control rising from the bottom; files dropped anywhere
 * go to the data room. Keyed by thread, so opening another conversation starts
 * every panel fresh.
 */
export function ExploreView() {
  const { threadId, chatOpen } = useShell();
  const wide = useWide();
  return (
    <div className="absolute inset-0 overflow-hidden">
      <Basemap padRight={chatOpen && wide ? 456 : 0} />
      <Suspense fallback={null}>
        <ChatDock key={threadId} />
      </Suspense>
      <MissionControl key={`mc-${threadId}`} />
      <DropTarget />
    </div>
  );
}

/** The chat dock sits beside the map (rather than over all of it) from md up. */
function useWide(): boolean {
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const media = window.matchMedia("(min-width: 768px)");
    setWide(media.matches);
    const on = () => setWide(media.matches);
    media.addEventListener("change", on);
    return () => media.removeEventListener("change", on);
  }, []);
  return wide;
}
