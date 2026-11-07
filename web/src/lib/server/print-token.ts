import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * The print page's pass for the export browser, which has no session: one
 * report, one user, five minutes, signed with the app's secret. The print
 * page accepts it instead of a session, and so do the two reads its figures
 * make (the user's own artifacts, a state's shapes); nothing else does.
 */

const TTL_MS = 5 * 60 * 1000;

function secret(): string {
  const value = process.env.BETTER_AUTH_SECRET || process.env.INTERNAL_API_TOKEN;
  if (!value) throw new Error("BETTER_AUTH_SECRET is not set: reports can't be printed.");
  return value;
}

function sign(payload: string): string {
  return createHmac("sha256", secret()).update(`print:${payload}`).digest("base64url");
}

export function printToken(reportId: string, userId: string, now = Date.now()): string {
  const payload = Buffer.from(JSON.stringify({ r: reportId, u: userId, e: now + TTL_MS })).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

function claimOf(token: string | null | undefined, now: number): { r: string; u: string } | null {
  const [payload, signature] = (token ?? "").split(".");
  if (!payload || !signature) return null;
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const claim = JSON.parse(Buffer.from(payload, "base64url").toString()) as { r?: string; u?: string; e?: number };
    if (!claim.r || !claim.u || typeof claim.e !== "number" || claim.e < now) return null;
    return { r: claim.r, u: claim.u };
  } catch {
    return null;
  }
}

/** The user a token was made for, if it is valid for this report. */
export function verifyPrintToken(token: string | null | undefined, reportId: string, now = Date.now()): string | null {
  const claim = claimOf(token, now);
  return claim?.r === reportId ? claim.u : null;
}

/**
 * For the data the print page loads (its artifacts, the state's shapes): the
 * user whose valid pass rides on the request as `?print=`. Access stays that
 * user's own, as with a session.
 */
export function printUser(request: Request, now = Date.now()): string | null {
  return claimOf(new URL(request.url).searchParams.get("print"), now)?.u ?? null;
}
