/**
 * Background jobs as the browser and the server read them: their shape, their
 * names ("Florida scan") and the task notifications that announce them. No
 * React here, so the server and the zero-cost checks share it.
 */

/** `lost`: the agent server no longer has the job's thread (it restarted before saving it). */
export type JobStatus = "pending" | "running" | "waiting" | "success" | "error" | "cancelled" | "lost";

export interface JobProgress {
  call: string | null;
  label: string;
  step: string;
  pct: number | null;
  detail: string | null;
  at: number;
}

export interface JobStep {
  id: string;
  name: string;
  args: string;
  status: "running" | "done" | "error";
}

export interface Job {
  id: string;
  agent: string;
  status: JobStatus;
  task: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  steps: JobStep[];
  progress: JobProgress[];
  result: string | null;
}

const TERMINAL = new Set<JobStatus>(["success", "error", "cancelled", "lost"]);
export const isDone = (job: Pick<Job, "status">) => TERMINAL.has(job.status);

// ---------------------------------------------------------------- naming

const STATE_NAMES: Record<string, string> = {
  AL: "Alabama",
  AK: "Alaska",
  AZ: "Arizona",
  AR: "Arkansas",
  CA: "California",
  CO: "Colorado",
  CT: "Connecticut",
  DE: "Delaware",
  DC: "District of Columbia",
  FL: "Florida",
  GA: "Georgia",
  HI: "Hawaii",
  ID: "Idaho",
  IL: "Illinois",
  IN: "Indiana",
  IA: "Iowa",
  KS: "Kansas",
  KY: "Kentucky",
  LA: "Louisiana",
  ME: "Maine",
  MD: "Maryland",
  MA: "Massachusetts",
  MI: "Michigan",
  MN: "Minnesota",
  MS: "Mississippi",
  MO: "Missouri",
  MT: "Montana",
  NE: "Nebraska",
  NV: "Nevada",
  NH: "New Hampshire",
  NJ: "New Jersey",
  NM: "New Mexico",
  NY: "New York",
  NC: "North Carolina",
  ND: "North Dakota",
  OH: "Ohio",
  OK: "Oklahoma",
  OR: "Oregon",
  PA: "Pennsylvania",
  RI: "Rhode Island",
  SC: "South Carolina",
  SD: "South Dakota",
  TN: "Tennessee",
  TX: "Texas",
  UT: "Utah",
  VT: "Vermont",
  VA: "Virginia",
  WA: "Washington",
  WV: "West Virginia",
  WI: "Wisconsin",
  WY: "Wyoming",
};

/** The state a region scan works on: from its scan call, else its progress, else its task. */
export function jobState(job: Job): string | null {
  const scan = job.steps.find((s) => s.name === "scan_region")?.args.split(" · ")[0];
  const label = job.progress.find((p) => p.label.startsWith("Scan · "))?.label.slice(7);
  const fromTask = job.task?.match(/\b([A-Z]{2})\b/g)?.find((code) => code in STATE_NAMES);
  const code = (scan ?? label ?? fromTask ?? "").toUpperCase();
  return code in STATE_NAMES ? code : null;
}

export function stateName(code: string): string {
  return STATE_NAMES[code] ?? code;
}

/** "Florida scan", or the agent's name for other jobs. */
export function jobTitle(job: Job): string {
  const state = job.agent === "region-scanner" ? jobState(job) : null;
  if (state) return `${stateName(state)} scan`;
  return job.agent === "region-scanner" ? "Region scan" : job.agent.replace(/-/g, " ");
}

// ---------------------------------------------------------------- notifications

export interface JobNotice {
  taskId: string;
  agent: string;
  status: string;
}

/**
 * A message the lead got from a finished job (deepagents' task notification:
 * a user-role message), or null. They show as a chip, not as the user's words.
 */
export function readJobNotice(content: unknown): JobNotice | null {
  const text =
    typeof content === "string"
      ? content
      : Array.isArray(content)
        ? content.map((p) => (p && typeof p === "object" && "text" in p ? String(p.text) : "")).join("")
        : "";
  if (!text.includes("<task-notification>")) return null;
  const tag = (name: string) => text.match(new RegExp(`<${name}>([^<]*)</${name}>`))?.[1]?.trim() ?? "";
  const taskId = tag("task-id");
  return taskId ? { taskId, agent: tag("agent-name"), status: tag("status") } : null;
}
