// What `npm run db:auth-schema` reads: the schema-shaping auth options on a
// placeholder adapter, so the generator never opens the real database.
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { schemaOptions } from "../src/lib/server/auth-options";

export const auth = betterAuth({
  ...schemaOptions,
  database: drizzleAdapter({}, { provider: "sqlite" }),
});
