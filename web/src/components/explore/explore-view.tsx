"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { MapCanvas } from "@/components/map/map-canvas";
import { MapPanel, PANEL_WIDTH } from "@/components/map/map-panel";
import { MissionControl } from "@/components/mission/mission-control";
import { MapStageProvider, useMapStage } from "@/lib/geo/stage";
import { useShell } from "@/lib/shell";
import { ChatDock } from "./chat-dock";
import { DropTarget } from "./drop-target";

/**
 * Explore: the map stage under the glass command bar — the agent's layers,
 * the Layers/Area panel on the left, the chat dock on the right and Mission
 * Control rising from the bottom; files dropped anywhere go to the data
 * room. Keyed by thread, so opening another conversation starts every panel
 * fresh.
 */
export function ExploreView() {
  const { threadId } = useShell();
  return (
    <div className="absolute inset-0 overflow-hidden">
      <MapStageProvider key={`map-${threadId}`}>
        <Stage />
      </MapStageProvider>
      <Suspense fallback={null}>
        <ChatDock key={threadId} />
      </Suspense>
      <MissionControl key={`mc-${threadId}`} />
      <DropTarget />
    </div>
  );
}

function Stage() {
  const { chatOpen, missionOpen } = useShell();
  const { panelOpen } = useMapStage();
  const wide = useWide();
  const sheet = useSheetHeight();
  const padding = useMemo(
    () => ({
      top: 64,
      right: chatOpen && wide ? 456 : 0,
      bottom: missionOpen ? sheet + 12 : 0,
      left: panelOpen && wide ? PANEL_WIDTH + 24 : 0,
    }),
    [chatOpen, missionOpen, panelOpen, wide, sheet],
  );
  return (
    <>
      <MapCanvas padding={padding} />
      <MapPanel bottom={missionOpen ? sheet + 12 : 0} />
    </>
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

/** Mission Control's height: min(46vh, 440px), as in its class list. */
function useSheetHeight(): number {
  const [height, setHeight] = useState(440);
  useEffect(() => {
    const read = () => setHeight(Math.min(window.innerHeight * 0.46, 440));
    read();
    window.addEventListener("resize", read);
    return () => window.removeEventListener("resize", read);
  }, []);
  return height;
}
