import "server-only";

import { BridgeError } from "./workspace";

/**
 * Map geometry from the workspace bridge (bridge/workspace_bridge/geo.py):
 * ZIP-area and county shapes, drive-time areas and drive times. Public data,
 * but only for signed-in users (the routes check), and cached by the browser.
 */

const BRIDGE = process.env.WORKSPACE_BRIDGE_URL ?? "http://127.0.0.1:2025";

export async function geo(path: string, init: RequestInit = {}): Promise<Response> {
  const token = process.env.INTERNAL_API_TOKEN;
  if (!token) throw new BridgeError(503, "The workspace bridge isn't configured (INTERNAL_API_TOKEN).");
  let res: Response;
  try {
    res = await fetch(`${BRIDGE}/geo/${path}`, {
      ...init,
      headers: { ...init.headers, authorization: `Bearer ${token}` },
      cache: "no-store",
    });
  } catch {
    throw new BridgeError(503, "The workspace bridge isn't running (make bridge).");
  }
  if (!res.ok) {
    const detail = ((await res.json().catch(() => ({}))) as { detail?: unknown }).detail;
    throw new BridgeError(res.status, typeof detail === "string" ? detail : `Map service error ${res.status}`);
  }
  return res;
}

/** Streams a bridge response to the browser with a cache lifetime. */
export function relay(res: Response, maxAge: number): Response {
  return new Response(res.body, {
    headers: {
      "content-type": res.headers.get("content-type") ?? "application/json",
      "cache-control": `private, max-age=${maxAge}`,
    },
  });
}

export function geoError(error: unknown): Response {
  if (error instanceof BridgeError) return Response.json({ error: error.message }, { status: error.status });
  throw error;
}
