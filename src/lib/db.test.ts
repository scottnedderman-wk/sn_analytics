import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  DEFAULT_SQLITE_PATH,
  ensureAppSchema,
  openAppDatabase,
  shouldCreateParentDir,
  sqlitePathFromEnv,
} from "./db";

test("sqlitePathFromEnv defaults to ./data/app.sqlite", () => {
  expect(sqlitePathFromEnv({})).toBe(DEFAULT_SQLITE_PATH);
});

test("sqlitePathFromEnv reads SQLITE_PATH", () => {
  expect(sqlitePathFromEnv({ SQLITE_PATH: "/data/app.sqlite" })).toBe("/data/app.sqlite");
});

test("shouldCreateParentDir is false only for /data", () => {
  expect(shouldCreateParentDir("/data/app.sqlite")).toBe(false);
  expect(shouldCreateParentDir("./data/app.sqlite")).toBe(true);
});

test("openAppDatabase creates the file and every cache table", async () => {
  const dir = mkdtempSync(join(tmpdir(), "sn-analytics-"));
  const path = join(dir, "nested", "app.sqlite");
  const db = await openAppDatabase(path);
  try {
    const rows = (await db`SELECT name FROM sqlite_master WHERE type = 'table'`) as Array<{ name: string }>;
    const names = rows.map((row) => row.name);
    for (const table of [
      "meta",
      "event_compare",
      "event_volume_daily",
      "event_volume_day",
      "event_analysis",
      "event_examples",
      "repo_contributor",
      "homepage_refresh_job",
    ]) {
      expect(names).toContain(table);
    }
    expect(existsSync(path)).toBe(true);
  } finally {
    await db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("ensureAppSchema is safe to run repeatedly", async () => {
  const db = await openAppDatabase(":memory:");
  try {
    await ensureAppSchema(db);
    await ensureAppSchema(db);
  } finally {
    await db.close();
  }
});

// Needs a throwaway Postgres: TEST_DATABASE_URL=postgres://localhost/sn_db
const url = process.env.TEST_DATABASE_URL;
const pg = url ? test : test.skip;

pg("the schema and the volume cache work on Postgres too", async () => {
  const db = new Bun.SQL(url!);
  try {
    await db`DROP TABLE IF EXISTS meta, event_compare, event_volume_daily, event_volume_day, event_analysis,
      event_examples, repo_contributor, homepage_refresh_job`;
    await ensureAppSchema(db);
    const { putVolumeDaily, listVolumeDaily, markVolumeDaysFetched, missingVolumeDays } = await import(
      "./eventVolumeCache"
    );
    const window = { start: "2026-08-17", end: "2026-08-18" };
    await putVolumeDaily(db, [{ source: "amp", repo: "r", eventName: "e", day: "2026-08-17", count: 5, fetchedAt: "t" }]);
    await putVolumeDaily(db, [
      { source: "amp", repo: "r", eventName: "e", day: "2026-08-17", count: 7, fetchedAt: "t2" },
    ]);
    expect(await listVolumeDaily(db, window)).toEqual([
      { source: "amp", repo: "r", eventName: "e", day: "2026-08-17", count: 7, fetchedAt: "t2" },
    ]);
    await markVolumeDaysFetched(db, "amp", ["2026-08-17"], "2026-08-25T00:00:00.000Z");
    expect(await missingVolumeDays(db, "amp", window)).toEqual(["2026-08-18"]);
  } finally {
    await db.close();
  }
});
