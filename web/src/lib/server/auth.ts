import "server-only";

import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { createAuthMiddleware } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { type AuditAction, clientIp, recordAudit } from "./audit";
import { baseURL, schemaOptions } from "./auth-options";
import { db } from "./db";
import * as schema from "./db/schema";

/**
 * Accounts: email + password to create one, passkeys to sign in after that.
 * Sessions are httpOnly cookies backed by the SQLite session table, with a
 * short signed cookie cache so most requests skip the database.
 */

const SIGN_IN_PATHS: Record<string, string> = {
  "/sign-in/email": "password",
  "/passkey/verify-authentication": "passkey",
};

export const auth = betterAuth({
  ...schemaOptions,
  baseURL,
  secret: process.env.BETTER_AUTH_SECRET,
  database: drizzleAdapter(db(), { provider: "sqlite", schema }),
  session: { cookieCache: { enabled: true, maxAge: 5 * 60 } },
  telemetry: { enabled: false },
  hooks: {
    after: createAuthMiddleware(async (ctx) => {
      const ip = ctx.request ? clientIp(ctx.request.headers) : null;
      const record = (action: AuditAction, userId?: string, detail?: Record<string, unknown>) =>
        recordAudit({ action, userId, ip, detail });
      const fresh = ctx.context.newSession;
      const current = ctx.context.session;
      if (ctx.path === "/sign-up/email" && fresh) record("auth.sign_up", fresh.user.id);
      else if (ctx.path in SIGN_IN_PATHS) {
        if (fresh) record("auth.sign_in", fresh.user.id, { method: SIGN_IN_PATHS[ctx.path] });
        else record("auth.sign_in_failed", undefined, { method: SIGN_IN_PATHS[ctx.path] });
      } else if (ctx.path === "/sign-out" && current) record("auth.sign_out", current.user.id);
      else if (ctx.path === "/passkey/verify-registration" && current) record("passkey.add", current.user.id);
      else if (ctx.path === "/passkey/delete-passkey" && current) record("passkey.delete", current.user.id);
    }),
  },
  plugins: [...schemaOptions.plugins, nextCookies()],
});

export type Session = typeof auth.$Infer.Session;
