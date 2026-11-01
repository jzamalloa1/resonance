import { passkey } from "@better-auth/passkey";
import type { BetterAuthOptions } from "better-auth";

/**
 * The Better Auth options that shape the database schema, kept apart from
 * auth.ts so `npm run db:auth-schema` can load them without the server-only
 * runtime (database connection, Next cookies, hooks).
 *
 * Passkeys are bound to the host name: open the app at the BETTER_AUTH_URL
 * host (localhost by default), not 127.0.0.1, or the browser refuses them.
 */

export const baseURL = process.env.BETTER_AUTH_URL ?? "http://localhost:3000";

export const schemaOptions = {
  appName: "Resonance",
  emailAndPassword: { enabled: true, minPasswordLength: 10, autoSignIn: true },
  plugins: [
    passkey({
      rpID: new URL(baseURL).hostname,
      rpName: "Resonance",
      origin: new URL(baseURL).origin,
    }),
  ],
} satisfies BetterAuthOptions;
