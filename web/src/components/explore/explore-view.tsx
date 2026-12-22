"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { ExploreDashboard, StageSwitch } from "@/components/dashboards/explore-dashboard";
import { AreaBriefWatcher } from "@/components/map/area-brief";
import { MapCanvas } from "@/components/map/map-canvas";
import { MapPanel, PANEL_WIDTH } from "@/components/map/map-panel";
import { QuadrantLens, SelectionChip } from "@/components/map/quadrant-lens";
import { MissionControl } from "@/components/mission/mission-control";
import { ExploreReport } from "@/components/reports/explore-report";
import { DashboardStageProvider, useDashboardStage } from "@/lib/dashboards/stage";
import { GenUIFunctions } from "@/lib/genui/catalog";
import { MapStageProvider, useMapStage } from "@/lib/geo/stage";
import { FocusStageProvider } from "@/lib/plan/stage";
import { ReportStageProvider } from "@/lib/reports/stage";
import { useShell } from "@/lib/shell";
import { ChatDock } from "./chat-dock";
import { DropTarget } from "./drop-target";

/**
 * Explore: the map stage under the glass command bar — the agent's layers,
 * the Layers/Area panel on the left, the chat dock on the right and Mission
 * Control rising from the bottom; files dropped anywhere go to the data
 * room. Keyed by thread, so opening another conversation starts every panel
 * fresh. The focus stage (lib/plan/stage.tsx) holds the Focus board's
 * proposal, plan and budget for the panel, the map and the chat. The map stage wraps the chat too: the agent's charts there
 * cross-filter the map. Once the conversation has a dashboard or a report, a
 * switch puts it on stage over the map; the report stage streams the report
 * in as the agent writes it.
 */
export function ExploreView() {
  const { threadId } = useShell();
  return (
    <div className="absolute inset-0 overflow-hidden">
      <MapStageProvider key={`map-${threadId}`}>
        <DashboardStageProvider>
          <FocusStageProvider>
            <ReportStageProvider>
              <GenUIFunctions />
              <AreaBriefWatcher />
              <Stage />
              <Suspense fallback={null}>
                <ChatDock />
              </Suspense>
              <MissionControl />
            </ReportStageProvider>
          </FocusStageProvider>
        </DashboardStageProvider>
      </MapStageProvider>
      <DropTarget />
    </div>
  );
}

function Stage() {
  const { chatOpen, missionOpen } = useShell();
  const { panelOpen } = useMapStage();
  const stageView = useDashboardStage()?.view;
  const onDashboard = stageView === "dashboard";
  const onReport = stageView === "report";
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
      <StageSwitch
        left={panelOpen && wide && !onDashboard && !onReport ? PANEL_WIDTH + 12 : 0}
        right={chatOpen && wide ? 444 : 0}
      />
      {onDashboard ? (
        <ExploreDashboard right={chatOpen && wide ? 444 : 0} bottom={missionOpen ? sheet + 12 : 0} />
      ) : onReport ? (
        <ExploreReport right={chatOpen && wide ? 444 : 0} bottom={missionOpen ? sheet + 12 : 0} />
      ) : (
        <>
          <MapPanel bottom={missionOpen ? sheet + 12 : 0} />
          <SelectionChip />
          <QuadrantLens
            left={panelOpen && wide ? PANEL_WIDTH + 12 : 0}
            right={chatOpen && wide ? 444 : 0}
            bottom={missionOpen ? sheet + 12 : 0}
          />
        </>
      )}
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
