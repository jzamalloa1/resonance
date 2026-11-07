/** Ratings, as the browser and the API see them (lib/server/feedback.ts). */

export const TARGET_KINDS = ["reply", "area", "prescriber", "tile", "material", "report", "section"] as const;
export type TargetKind = (typeof TARGET_KINDS)[number];

/** The LangSmith feedback key per target. */
export const FEEDBACK_KEYS: Record<TargetKind, string> = {
  reply: "user_rating",
  area: "area_rating",
  prescriber: "prescriber_rating",
  tile: "tile_rating",
  material: "material_rating",
  report: "report_rating",
  section: "report_section_rating",
};

export const TARGET_LABELS: Record<TargetKind, string> = {
  reply: "Replies",
  area: "Areas",
  prescriber: "Prescribers",
  tile: "Dashboard tiles",
  material: "Drafts",
  report: "Reports",
  section: "Report sections",
};

export interface Rating {
  id: string;
  threadId: string | null;
  runId: string | null;
  targetKind: TargetKind;
  targetId: string;
  targetLabel: string | null;
  score: 1 | -1;
  reason: string | null;
  comment: string | null;
  depth: string | null;
  /** "pending" while it is on its way. */
  langsmith: "sent" | "failed" | "pending" | "no_run" | "off";
  createdAt: number;
  updatedAt: number;
}

/** Quick reasons offered per target and thumb. */
export const REASONS: Record<TargetKind, { up: string[]; down: string[] }> = {
  reply: {
    up: ["Accurate", "Useful next step", "Clear", "Well sourced"],
    down: ["Wrong or unsupported", "Off label", "Missed the question", "Too long", "Too slow"],
  },
  area: {
    up: ["Good fit", "Strong need", "Reachable"],
    down: ["Not a fit: rural access", "Already saturated", "Payer barriers", "Data looks wrong"],
  },
  prescriber: {
    up: ["Good target", "Open to the class"],
    down: ["Not a target", "Wrong specialty", "Already covered", "Retired or moved"],
  },
  tile: {
    up: ["Useful", "Clear"],
    down: ["Wrong numbers", "Not useful", "Hard to read"],
  },
  material: {
    up: ["Ready for MLR", "Right tone"],
    down: ["Off label", "Wrong audience", "Claims too strong", "Needs Spanish"],
  },
  report: {
    up: ["Ready to share", "Clear recommendation", "Well sourced"],
    down: ["Missing a section", "Numbers look wrong", "Too long", "Not actionable"],
  },
  section: {
    up: ["Clear", "Well sourced", "Useful"],
    down: ["Unsupported numbers", "Too long", "Unclear", "Off label"],
  },
};

/** Down-reasons that say "leave this area out": the rating offers to remember it. */
export const EXCLUDING_REASONS = new Set(["Not a fit: rural access", "Already saturated", "Payer barriers"]);
