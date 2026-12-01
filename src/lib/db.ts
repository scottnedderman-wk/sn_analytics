import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { openPg, pgConfigFromEnv } from "./pg";

/**
 * The app database. Bun.SQL speaks both Postgres (deployed, via the platform's RDS) and SQLite
 * (local development and tests), so every query is written once with tagged templates.
 */
export type Db = Bun.SQL;

export const DEFAULT_SQLITE_PATH = "./data/app.sqlite";

export function sqlitePathFromEnv(env: { SQLITE_PATH?: string } = process.env): string {
  return env.SQLITE_PATH ?? DEFAULT_SQLITE_PATH;
}

export function shouldCreateParentDir(sqlitePath: string): boolean {
  return dirname(sqlitePath) !== "/data";
}

/** Creates the cache tables. The DDL is deliberately the common subset of SQLite and Postgres. */
export async function ensureAppSchema(db: Db): Promise<void> {
  await db`CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT)`;
  await db`CREATE TABLE IF NOT EXISTS event_compare (
    repo TEXT NOT NULL,
    event_name TEXT NOT NULL,
    snapshot_json TEXT NOT NULL,
    refreshed_at TEXT,
    last_error TEXT,
    PRIMARY KEY (repo, event_name)
  )`;
  await db`CREATE TABLE IF NOT EXISTS event_volume_daily (
    source TEXT NOT NULL,
    repo TEXT NOT NULL,
    event_name TEXT NOT NULL,
    day TEXT NOT NULL,
    count INTEGER NOT NULL,
    fetched_at TEXT NOT NULL,
    PRIMARY KEY (source, repo, event_name, day)
  )`;
  await db`CREATE INDEX IF NOT EXISTS event_volume_daily_day ON event_volume_daily (day)`;
  await db`CREATE TABLE IF NOT EXISTS event_volume_day (
    source TEXT NOT NULL,
    day TEXT NOT NULL,
    fetched_at TEXT NOT NULL,
    PRIMARY KEY (source, day)
  )`;
  await db`CREATE TABLE IF NOT EXISTS event_analysis (
    repo TEXT NOT NULL,
    event_name TEXT NOT NULL,
    day TEXT NOT NULL,
    result_json TEXT NOT NULL,
    fetched_at TEXT NOT NULL,
    PRIMARY KEY (repo, event_name, day)
  )`;
  await db`CREATE TABLE IF NOT EXISTS event_examples (
    repo TEXT NOT NULL,
    event_name TEXT NOT NULL,
    day TEXT NOT NULL,
    paired INTEGER NOT NULL,
    amp_json TEXT,
    ai_json TEXT,
    fetched_at TEXT NOT NULL,
    PRIMARY KEY (repo, event_name, day)
  )`;
  await db`CREATE TABLE IF NOT EXISTS repo_contributor (
    repo TEXT NOT NULL,
    rank INTEGER NOT NULL,
    login TEXT NOT NULL,
    name TEXT NOT NULL,
    contributions INTEGER NOT NULL,
    fetched_at TEXT NOT NULL,
    PRIMARY KEY (repo, rank)
  )`;
  await db`CREATE TABLE IF NOT EXISTS homepage_refresh_job (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    status TEXT NOT NULL,
    window_start TEXT,
    window_end TEXT,
    completed INTEGER NOT NULL,
    total INTEGER NOT NULL,
    message TEXT NOT NULL,
    error TEXT,
    started_at TEXT,
    updated_at TEXT,
    finished_at TEXT
  )`;
}

/** SQLite file (or ":memory:") with the schema applied. */
export async function openAppDatabase(sqlitePath: string): Promise<Db> {
  if (sqlitePath !== ":memory:" && shouldCreateParentDir(sqlitePath)) {
    mkdirSync(dirname(sqlitePath), { recursive: true });
  }
  const db = new Bun.SQL(`sqlite://${sqlitePath}`);
  await ensureAppSchema(db);
  return db;
}

/** Postgres when the platform provides it, otherwise SQLite at SQLITE_PATH. */
export async function openConfiguredDatabase(
  env: Record<string, string | undefined> = process.env,
): Promise<{ db: Db; kind: "postgres" | "sqlite" }> {
  const config = pgConfigFromEnv(env);
  if (config) {
    const db = openPg(config);
    await ensureAppSchema(db);
    return { db, kind: "postgres" };
  }
  return { db: await openAppDatabase(sqlitePathFromEnv(env)), kind: "sqlite" };
}
