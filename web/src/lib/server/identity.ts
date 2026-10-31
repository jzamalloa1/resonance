import "server-only";

/**
 * Who is asking. The only source of the user id the route stamps on agent
 * requests — never a header or body the browser controls.
 *
 * Phase 0 (scaffold): one fixed local developer, so the end-to-end path can be
 * proved before accounts exist. Phase 1 replaces this with the Better Auth
 * session (email/password + passkeys) and keeps the signature.
 */
export interface SessionUser {
  id: string;
  name: string;
}

export async function currentUser(): Promise<SessionUser | null> {
  if (process.env.NODE_ENV === "production") return null;
  return { id: "local-dev", name: "Local developer" };
}
