"use client";

import { passkeyClient } from "@better-auth/passkey/client";
import { createAuthClient } from "better-auth/react";

/** Talks to /api/auth on this origin. Passkeys use the browser's WebAuthn. */
export const authClient = createAuthClient({ plugins: [passkeyClient()] });

export const { useSession, signIn, signUp, signOut } = authClient;
