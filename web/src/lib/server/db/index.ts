import "server-only";

import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { type BetterSQLite3Database, drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { PHASE_PRODUCTION_BUILD } from "next/constants";
import * as schema from "./schema";

/**
 * The app database: one local SQLite file for accounts, sessions, passkeys,
 * conversations and the audit log. `next dev` and `next start` run from web/,
 * so the default lands in the repo's data/ folder (gitignored).
 *
 * Migrations (web/drizzle/, from `npm run db:generate`) are applied when the
 * connection opens, so a fresh clone needs no setup step. One connection per
 * server process, kept on globalThis to survive dev hot reloads.
 */

export type Db = BetterSQLite3Database<typeof schema>;

// `next build` loads routes in parallel workers, and auth opens the database as it loads. The
// build needs no data, so each worker gets its own in-memory copy: workers creating one fresh
// file at once trip over each other's locks and migrations.
const DB_PATH =
  process.env.NEXT_PHASE === PHASE_PRODUCTION_BUILD
    ? ":memory:"
    : (process.env.RESONANCE_DB ?? path.resolve(process.cwd(), "..", "data", "resonance.sqlite"));
const MIGRATIONS = path.join(process.cwd(), "drizzle");

const globalForDb = globalThis as unknown as { __resonanceDb?: Db };

export function db(): Db {
  if (globalForDb.__resonanceDb) return globalForDb.__resonanceDb;
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  const sqlite = new Database(DB_PATH);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("busy_timeout = 5000");
  const conn = drizzle(sqlite, { schema });
  migrate(conn, { migrationsFolder: MIGRATIONS });
  globalForDb.__resonanceDb = conn;
  return conn;
}
