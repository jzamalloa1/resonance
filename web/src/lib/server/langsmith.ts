import "server-only";

/**
 * LangSmith, for ratings: each one becomes feedback on its run's trace, and the
 * Feedback page links to traces. A LangGraph server run is traced with its run
 * id as the trace's id, so the run id the stream names is all we need.
 *
 * Plain REST (the endpoints `langsmith`'s client wraps), server-side only: the
 * key never reaches the browser. Without a key, or with tracing off, nothing
 * is sent and ratings stay local.
 */

const API = (process.env.LANGSMITH_ENDPOINT ?? "https://api.smith.langchain.com").replace(/\/$/, "");
const KEY = () => process.env.LANGSMITH_API_KEY;
const PROJECT = () => process.env.LANGSMITH_PROJECT ?? "default";

export function langsmithOn(): boolean {
  return !!KEY() && /^(1|true)$/i.test(process.env.LANGSMITH_TRACING ?? "");
}

async function call(path: string, init: RequestInit): Promise<Response> {
  return fetch(`${API}${path}`, {
    ...init,
    headers: { "content-type": "application/json", "x-api-key": KEY() ?? "", ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(8000),
  });
}

export interface LangSmithFeedback {
  /** Ours: the same id on every update of one rating. */
  id: string;
  runId: string;
  key: string;
  score: number;
  value?: string | null;
  comment?: string | null;
  metadata?: Record<string, unknown>;
}

/** Creates or updates one rating's feedback. Resolves to "sent" or "failed"; never throws. */
export async function sendFeedback(f: LangSmithFeedback, update: boolean): Promise<"sent" | "failed"> {
  try {
    const body = { score: f.score, value: f.value ?? null, comment: f.comment ?? null };
    let res = update ? await call(`/feedback/${f.id}`, { method: "PATCH", body: JSON.stringify(body) }) : null;
    if (!res || res.status === 404) {
      res = await call("/feedback", {
        method: "POST",
        body: JSON.stringify({
          id: f.id,
          run_id: f.runId,
          trace_id: f.runId,
          key: f.key,
          ...body,
          feedback_source: { type: "app", metadata: { app: "resonance", ...(f.metadata ?? {}) } },
        }),
      });
    }
    if (!res.ok) console.error("[langsmith] feedback", res.status, (await res.text()).slice(0, 200));
    return res.ok ? "sent" : "failed";
  } catch (error) {
    console.error("[langsmith] feedback failed", error);
    return "failed";
  }
}

let project: Promise<{ tenant: string; id: string } | null> | null = null;

/** The trace's page in LangSmith, or null when the project can't be found. */
export async function traceUrl(runId: string): Promise<string | null> {
  if (!KEY()) return null;
  project ??= call(`/sessions?name=${encodeURIComponent(PROJECT())}&limit=1`, { method: "GET" })
    .then((r) => (r.ok ? r.json() : []))
    .then((rows: { id?: string; tenant_id?: string }[]) =>
      rows[0]?.id && rows[0]?.tenant_id ? { tenant: rows[0].tenant_id, id: rows[0].id } : null,
    )
    .catch(() => null);
  const p = await project;
  if (!p) {
    project = null;
    return null;
  }
  const web = API.replace("://api.", "://").replace(/\/api(\/v\d+)?$/, "");
  return `${web}/o/${p.tenant}/projects/p/${p.id}/r/${runId}?poll=true`;
}
