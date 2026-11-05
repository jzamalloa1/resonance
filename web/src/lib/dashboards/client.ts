import type { Dashboard, Tile, VersionPreview } from "./types";

/** Browser calls for dashboards, shared by Explore's canvas and the dashboard page. */

export type Edit = (tiles: Tile[]) => Tile[];

async function json<T>(res: Response): Promise<T> {
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(body.error ?? res.statusText);
  return body;
}

function send(url: string, method: string, body: unknown): Promise<Response> {
  return fetch(url, {
    method,
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

/**
 * Saves the user's edit on top of `base`. If the agent saved a newer version
 * meanwhile (409), the same edit is applied to that version instead.
 */
export async function saveEdit(base: Dashboard, fn: Edit, note: string, title?: string): Promise<Dashboard> {
  const patch = (d: Dashboard) =>
    send(`/api/dashboards/${d.id}`, "PATCH", { tiles: fn(d.tiles), title, note, baseVersion: d.version });
  const res = await patch(base);
  if (res.status === 409) {
    const { dashboard: newer } = (await res.json()) as { dashboard: Dashboard };
    return (await json<{ dashboard: Dashboard }>(await patch(newer))).dashboard;
  }
  return (await json<{ dashboard: Dashboard }>(res)).dashboard;
}

export async function restoreVersion(id: string, version: number): Promise<Dashboard> {
  return (await json<{ dashboard: Dashboard }>(await send(`/api/dashboards/${id}/versions`, "POST", { version })))
    .dashboard;
}

export async function getVersion(id: string, version: number): Promise<VersionPreview> {
  return json<VersionPreview>(
    await fetch(`/api/dashboards/${id}/versions?version=${version}`, { credentials: "same-origin" }),
  );
}

export async function pinChart(threadId: string, chartId: string): Promise<Dashboard> {
  return (await json<{ dashboard: Dashboard }>(await send("/api/dashboards/pin", "POST", { threadId, chartId })))
    .dashboard;
}

export async function getDashboardById(id: string): Promise<Dashboard> {
  return (await json<{ dashboard: Dashboard }>(await fetch(`/api/dashboards/${id}`, { credentials: "same-origin" })))
    .dashboard;
}

export async function getThreadDashboard(threadId: string): Promise<Dashboard | null> {
  const res = await fetch(`/api/dashboards?threadId=${encodeURIComponent(threadId)}`, { credentials: "same-origin" });
  return (await json<{ dashboard: Dashboard | null }>(res)).dashboard;
}
