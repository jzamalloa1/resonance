import { io } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/server/auth";

/** Someone already signed in has no business on the sign-in pages. */
export async function RedirectIfSignedIn() {
  // The session read uses the clock; keep it out of prefetch prerenders (see requireUser).
  await io();
  const session = await auth.api.getSession({ headers: await headers() });
  if (session) redirect("/explore");
  return null;
}
