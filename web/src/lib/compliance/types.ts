/** LabelGuard's findings (agent/compliance/label.py), as the agent state and the API carry them. */

export interface Finding {
  kind: "age" | "indication" | "claim";
  severity: "block" | "warn";
  term: string;
  reason: string;
  excerpt: string;
  start: number;
  end: number;
  field: string | null;
}

/** A flag on one of the lead's replies (the `compliance` state key). */
export interface ComplianceFlag {
  message_id: string;
  findings: Finding[];
  label: string;
  at: number;
}

export function readFlags(state: unknown): ComplianceFlag[] {
  const value = (state as { compliance?: unknown } | undefined)?.compliance;
  return Array.isArray(value) ? (value as ComplianceFlag[]).filter((f) => f && typeof f.message_id === "string") : [];
}

export const WATERMARK = "DRAFT · For MLR review · Not for distribution";

export const CHANNELS: Record<string, string> = {
  leave_behind: "Leave-behind",
  email: "Email",
  flyer: "Flyer",
  event_invite: "Event invite",
  social_post: "Social post",
  pharmacy_poster: "Pharmacy poster",
  letter: "Letter",
  talking_points: "Talking points",
};

export const AUDIENCES: Record<string, string> = {
  hcp: "Prescribers",
  patient: "Patients",
  pharmacist: "Pharmacists",
  community: "Community",
};

export const LANGUAGES: Record<string, string> = { en: "English", es: "Spanish", "en+es": "English + Spanish" };

/** A draft's fields, as `draft_outreach_material` takes them. */
export interface MaterialArgs {
  title?: string;
  channel?: string;
  audience?: string;
  language?: string;
  areas?: string[];
  headline?: string;
  body?: string;
  call_to_action?: string | null;
  fair_balance?: string | null;
  audience_note?: string | null;
  references?: string[];
  rationale?: string | null;
}

/** The fields LabelGuard checks (middleware/label_guard.py MATERIAL_FIELDS). */
export const CHECKED_FIELDS = ["title", "headline", "body", "call_to_action", "fair_balance", "audience_note"] as const;

/** What a stored draft's artifact holds: its fields as rows, the rest in meta. */
export function materialOf(artifact: { title: string; meta: Record<string, unknown>; data: { data: unknown[][] } }) {
  const fields = Object.fromEntries(artifact.data.data.map(([k, v]) => [String(k), v]));
  const meta = artifact.meta;
  return {
    title: artifact.title,
    channel: meta.channel as string,
    audience: meta.audience as string,
    language: meta.language as string,
    areas: (meta.areas as string[]) ?? [],
    references: (meta.references as string[]) ?? [],
    headline: fields.headline as string,
    body: fields.body as string,
    call_to_action: (fields.call_to_action as string) ?? null,
    fair_balance: (fields.fair_balance as string) ?? null,
  } satisfies MaterialArgs;
}
