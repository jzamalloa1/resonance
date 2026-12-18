import "server-only";

import { io } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "./auth";

/**
 * Who is asking: the Better Auth session, read from the request's cookies.
 * The only source of the user id the CopilotKit route stamps on agent
 * requests — never a header or body the browser controls.
 */
export interface SessionUser {
  id: string;
  name: string;
  email: string;
}

/** For route handlers: the user behind this request, or null. */
export async function currentUser(requestHeaders: Headers): Promise<SessionUser | null> {
  const session = await auth.api.getSession({ headers: requestHeaders });
  if (!session) return null;
  return { id: session.user.id, name: session.user.name, email: session.user.email };
}

/**
 * For server components: the signed-in user, or a redirect to sign in. Reads
 * the request, so it must render behind a <Suspense> boundary.
 *
 * With Partial Prefetching, `headers()` can resolve during a prefetch's
 * prerender, and Better Auth then reads the clock (session expiry), which Next
 * 16.5 rejects there. `io()` keeps the session read, and whatever the caller
 * renders after it, at request time.
 */
export async function requireUser(): Promise<SessionUser> {
  await io();
  const user = await currentUser(await headers());
  if (!user) redirect("/login");
  return user;
}
