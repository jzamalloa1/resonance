import { defineConfig } from "drizzle-kit";

// `npm run db:generate` diffs the schema against web/drizzle/ and writes the
// next migration; the app applies pending ones on start (src/lib/server/db).
export default defineConfig({
  dialect: "sqlite",
  schema: "./src/lib/server/db/schema.ts",
  out: "./drizzle",
});
