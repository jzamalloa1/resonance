"use client";

import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { approvalValue, type Decision, readApproval } from "@/components/approvals/approval-card";
import { UseAgentUpdate, useAgent, useAgentContext, useInterrupt } from "@/lib/copilotkit/react";
import { useDashboardStage } from "@/lib/dashboards/stage";
import { useArtifact } from "@/lib/geo/data";
import { useMapStage } from "@/lib/geo/stage";
import type { Artifact } from "@/lib/geo/types";
import { AGENT_ID, useShell } from "@/lib/shell";
import { type Allocation, allocate } from "./optimizer";
import {
  type DriverSummary,
  type DriversRef,
  driverSummary,
  type FocusProposal,
  type FocusState,
  type PlanCurve,
  type PlanMeta,
  planCurves,
  planMeta,
  readDrivers,
  readFocus,
} from "./types";

/**
 * The Focus board's shared state: the driver model and the approved focus
 * (the `drivers` and `focus` state keys, artifacts fetched by id), the
 * proposal waiting for the user, and the budget the user is trying.
 *
 * The proposal is an interrupt (`propose_focus_areas`). A headless
 * `useInterrupt` here owns it, so it survives the chat closing (the chat
 * unmounts; on a phone the board and the chat take turns): the Focus board
 * shows it with the data, the chat's tool card mirrors it, and either sends
 * the decision. The budget slider re-splits the plan in the browser
 * (optimizer.ts, the Python twin's arithmetic); the agent sees the user's
 * budget as app context.
 */

interface Pending {
  key: string;
  proposal: FocusProposal;
  resolve: (decisions: Decision[]) => void;
}

export interface FocusStage {
  driversRef: DriversRef | null;
  drivers: Artifact | null;
  summary: DriverSummary | null;
  focus: FocusState | null;
  plan: Artifact | null;
  meta: PlanMeta | null;
  curves: PlanCurve[];
  /** The budget the plan is split at: the user's, or the agent's. */
  budget: number | null;
  budgetSource: "agent" | "user";
  setBudget: (usd: number) => void;
  resetBudget: () => void;
  allocation: Allocation | null;
  /** The proposal waiting for the user, if any. */
  pending: FocusProposal | null;
  dropped: { areas: ReadonlySet<string>; prescribers: ReadonlySet<string> };
  toggleArea: (zcta: string) => void;
  togglePrescriber: (npi: string) => void;
  approve: () => void;
  reject: (reason: string) => void;
  /** Sent, waiting for the run to pick it up. */
  deciding: boolean;
  focusZctas: string[];
  proposedZctas: string[];
  openBoard: () => void;
}

const FocusStageContext = createContext<FocusStage | null>(null);

export function useFocusStage(): FocusStage | null {
  return useContext(FocusStageContext);
}

const FOCUS_TOOL = "propose_focus_areas";

function isProposal(value: unknown): boolean {
  const approval = readApproval(approvalValue(value));
  return !!approval?.actions.length && approval.actions.every((a) => a.name === FOCUS_TOOL);
}

/** Registers the open proposal with the stage while the interrupt lasts. */
function Bridge({
  value,
  resolve,
  onOpen,
}: {
  value: unknown;
  resolve: (decisions: Decision[]) => void;
  onOpen: (pending: Pending | null) => void;
}) {
  const approval = readApproval(approvalValue(value));
  const proposal = (approval?.actions[0]?.args.proposal ?? null) as FocusProposal | null;
  const key = JSON.stringify(proposal);
  const resolveRef = useRef(resolve);
  resolveRef.current = resolve;
  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed on the proposal's content
  useEffect(() => {
    if (!proposal) return;
    onOpen({ key, proposal, resolve: (d) => resolveRef.current(d) });
    return () => onOpen(null);
  }, [key, onOpen]);
  return null;
}

export function FocusStageProvider({ children }: { children: ReactNode }) {
  const shell = useShell();
  const map = useMapStage();
  const board = useDashboardStage();
  const { agent } = useAgent({ agentId: AGENT_ID, updates: [UseAgentUpdate.OnStateChanged] });
  const state = agent?.state;
  const driversRef = useMemo(() => readDrivers(state), [state]);
  const focus = useMemo(() => readFocus(state), [state]);
  const drivers = useArtifact(driversRef?.artifact).data;
  const plan = useArtifact(focus?.plan?.artifact).data;
  const summary = useMemo(() => driverSummary(drivers), [drivers]);
  const meta = useMemo(() => planMeta(plan), [plan]);
  const curves = useMemo(() => planCurves(plan), [plan]);

  // ------------------------------------------------------------ the proposal
  const [pending, setPending] = useState<Pending | null>(null);
  const [droppedAreas, setDroppedAreas] = useState<Set<string>>(new Set());
  const [droppedPrescribers, setDroppedPrescribers] = useState<Set<string>>(new Set());
  const [deciding, setDeciding] = useState(false);
  // The same proposal re-registering (a re-render) keeps the user's choices; a new one starts fresh.
  const pendingKey = useRef<string | null>(null);
  const onOpen = useCallback((next: Pending | null) => {
    const same = next !== null && pendingKey.current === next.key;
    pendingKey.current = next?.key ?? null;
    if (!same) {
      setDroppedAreas(new Set());
      setDroppedPrescribers(new Set());
      setDeciding(false);
    }
    setPending(next);
  }, []);
  const bridge = useInterrupt({
    agentId: AGENT_ID,
    renderInChat: false,
    enabled: (event) => isProposal(event.value),
    render: ({ interrupt, event, resolve }) => (
      <Bridge value={interrupt ?? event.value} resolve={(decisions) => resolve({ decisions })} onOpen={onOpen} />
    ),
  });

  const toggle = (set: (fn: (s: Set<string>) => Set<string>) => void) => (id: string) =>
    set((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const toggleArea = useCallback(toggle(setDroppedAreas), []);
  const togglePrescriber = useCallback(toggle(setDroppedPrescribers), []);

  const approve = useCallback(() => {
    if (!pending || deciding) return;
    const p = pending.proposal;
    const areas = (p.areas ?? []).filter((a) => !droppedAreas.has(a.zcta));
    if (!areas.length) return;
    const kept = new Set(areas.map((a) => a.zcta));
    const prescribers = (p.prescribers ?? []).filter((r) => kept.has(r.zcta) && !droppedPrescribers.has(r.npi));
    const edited = areas.length !== (p.areas ?? []).length || prescribers.length !== (p.prescribers ?? []).length;
    setDeciding(true);
    pending.resolve([
      edited
        ? { type: "edit", edited_action: { name: FOCUS_TOOL, args: { proposal: { ...p, areas, prescribers } } } }
        : { type: "approve" },
    ]);
  }, [pending, deciding, droppedAreas, droppedPrescribers]);
  const reject = useCallback(
    (reason: string) => {
      if (!pending || deciding) return;
      setDeciding(true);
      pending.resolve([
        {
          type: "reject",
          message: reason.trim()
            ? `The user rejected these focus areas: ${reason.trim()}`
            : "The user rejected these focus areas.",
        },
      ]);
    },
    [pending, deciding],
  );

  // ------------------------------------------------------------ the budget
  const [userBudget, setUserBudget] = useState<number | null>(null);
  // A new plan from the agent takes over the slider again.
  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed on the plan's time
  useEffect(() => setUserBudget(null), [focus?.plan?.at]);
  const budget = userBudget ?? focus?.plan?.budget ?? meta?.budget ?? null;
  const allocation = useMemo(
    () => (curves.length && budget !== null ? allocate(curves, budget, meta?.min_return ?? 0) : null),
    [curves, budget, meta?.min_return],
  );

  // ------------------------------------------------------------ app context for the agent
  const context = useMemo(() => {
    const value: Record<string, string | number | boolean | null> = {};
    if (pending) {
      value.reviewing_your_proposal = true;
      value.areas_dropped_so_far = droppedAreas.size;
    }
    if (focus) value.approved_focus_areas = focus.areas.map((a) => a.zcta).join(" ");
    if (userBudget !== null && allocation) {
      value.plan_budget_set_by_user = Math.round(userBudget);
      value.new_patients_a_year_at_that_budget = Math.round(allocation.totalNbrx);
      value.held_back = Math.round(allocation.heldBack);
    }
    return value;
  }, [pending, droppedAreas, focus, userBudget, allocation]);
  useAgentContext({ description: "resonance.focus", value: context });

  const openBoard = useCallback(() => {
    board?.setView("map");
    map.setTab("focus");
    map.setPanelOpen(true);
    if (window.matchMedia("(max-width: 767px)").matches) shell.setChatOpen(false);
  }, [board, map, shell]);

  const focusZctas = useMemo(() => focus?.areas.map((a) => a.zcta) ?? [], [focus]);
  const proposedZctas = useMemo(
    () => (pending?.proposal.areas ?? []).map((a) => a.zcta).filter((z) => !droppedAreas.has(z)),
    [pending, droppedAreas],
  );

  // A new proposal opens the board and flies to its areas.
  const seen = useRef<string | null>(null);
  useEffect(() => {
    if (pending && seen.current !== pending.key) {
      seen.current = pending.key;
      board?.setView("map");
      map.setTab("focus");
      map.setPanelOpen(true);
      const zctas = (pending.proposal.areas ?? []).map((a) => a.zcta);
      if (zctas.length) map.flyTo(zctas, pending.proposal.title ?? "Proposed focus areas");
    }
  }, [pending, board, map]);

  const value: FocusStage = {
    driversRef,
    drivers,
    summary,
    focus,
    plan,
    meta,
    curves,
    budget,
    budgetSource: userBudget !== null ? "user" : "agent",
    setBudget: setUserBudget,
    resetBudget: () => setUserBudget(null),
    allocation,
    pending: pending?.proposal ?? null,
    dropped: { areas: droppedAreas, prescribers: droppedPrescribers },
    toggleArea,
    togglePrescriber,
    approve,
    reject,
    deciding,
    focusZctas,
    proposedZctas,
    openBoard,
  };
  return (
    <FocusStageContext.Provider value={value}>
      {bridge ?? null}
      {children}
    </FocusStageContext.Provider>
  );
}
