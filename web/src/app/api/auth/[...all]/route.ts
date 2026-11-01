import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/lib/server/auth";

/** Better Auth's endpoints: sign-up, sign-in (password and passkey), sessions, passkeys. */
export const { GET, POST } = toNextJsHandler(auth);
