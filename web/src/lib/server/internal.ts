import "server-only";

import { timingSafeEqual } from "node:crypto";
import { USER_HEADER } from "@/lib/agent/run-context";

/**
 * Requests from the agent process (its tools read the data room). They carry
 * INTERNAL_API_TOKEN and the user the run belongs to — the id the CopilotKit
 * route stamped into the run's context from the session, never one the
 * browser chose. Returns that user id, or null for anything else.
 */
export function internalUser(request: Request): string | null {
  const token = process.env.INTERNAL_API_TOKEN;
  const given = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token || given.length !== token.length) return null;
  if (!timingSafeEqual(Buffer.from(given), Buffer.from(token))) return null;
  return request.headers.get(USER_HEADER) || null;
}

export const unauthorized = () => Response.json({ error: "unauthorized" }, { status: 401 });
