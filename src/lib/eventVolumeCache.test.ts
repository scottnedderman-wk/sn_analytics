import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openAppDatabase, type Db } from "./db";
import {
  AI_SOURCE_VERSION,
  eventVolumeSeries,
  listEventVolumeDaily,
  listVolumeDaily,
  markVolumeDaysFetched,
  missingVolumeDays,
  putVolumeDaily,
} from "./eventVolumeCache";

async function tmpDb() {
  const dir = mkdtempSync(join(tmpdir(), "sn-analytics-"));
  const db = await openAppDatabase(join(dir, "app.sqlite"));
  return { dir, db };
}

const window = { start: "2026-08-17", end: "2026-08-18" };

test("missingVolumeDays is the whole window until a source is marked fetched", async () => {
  const { dir, db } = await tmpDb();
  try {
    expect(await missingVolumeDays(db, "amp", window)).toEqual(["2026-08-17", "2026-08-18"]);
    await markVolumeDaysFetched(db, "amp", ["2026-08-17"], "2026-08-20T00:00:00.000Z");
    expect(await missingVolumeDays(db, "amp", window)).toEqual(["2026-08-18"]);
    expect(await missingVolumeDays(db, "ai", window)).toEqual(["2026-08-17", "2026-08-18"]);
  } finally {
    await db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("put and list volume daily rows for a window", async () => {
  const { dir, db } = await tmpDb();
  try {
    await putVolumeDaily(db, [
      {
        source: "amp",
        repo: "wdesk_sdk",
        eventName: "General Experience Loading",
        day: "2026-08-17",
        count: 4,
        fetchedAt: "2026-08-20T00:00:00.000Z",
      },
      {
        source: "ai",
        repo: "wdesk_sdk",
        eventName: "General Experience Loading",
        day: "2026-08-17",
        count: 5,
        fetchedAt: "2026-08-20T00:00:00.000Z",
      },
      {
        source: "amp",
        repo: "wdesk_sdk",
        eventName: "General Experience Loading",
        day: "2026-08-19",
        count: 9,
        fetchedAt: "2026-08-20T00:00:00.000Z",
      },
    ]);
    const rows = await listVolumeDaily(db, window);
    expect((await listEventVolumeDaily(db, "wdesk_sdk", "General Experience Loading", window)).map((row) => [row.source, row.day, row.count])).toEqual([
      ["ai", "2026-08-17", 5],
      ["amp", "2026-08-17", 4],
    ]);
    expect(rows).toEqual([
      {
        source: "ai",
        repo: "wdesk_sdk",
        eventName: "General Experience Loading",
        day: "2026-08-17",
        count: 5,
        fetchedAt: "2026-08-20T00:00:00.000Z",
      },
      {
        source: "amp",
        repo: "wdesk_sdk",
        eventName: "General Experience Loading",
        day: "2026-08-17",
        count: 4,
        fetchedAt: "2026-08-20T00:00:00.000Z",
      },
    ]);
  } finally {
    await db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("eventVolumeSeries fills every day in the window", async () => {
  const rows = [
    { source: "amp" as const, day: "2026-08-17", count: 4 },
    { source: "ai" as const, day: "2026-08-18", count: 7 },
  ];
  expect(eventVolumeSeries(window, rows, true)).toEqual([
    { date: "2026-08-17", amp: 4, ai: 0 },
    { date: "2026-08-18", amp: 0, ai: 7 },
  ]);
  expect(eventVolumeSeries(window, rows, false)).toEqual([
    { date: "2026-08-17", amp: 4, ai: null },
    { date: "2026-08-18", amp: 0, ai: null },
  ]);
});

let memoryDb: Db | undefined;
afterEach(async () => {
  await memoryDb?.close();
  memoryDb = undefined;
});

const settleWindow = { start: "2026-08-17", end: "2026-08-20" };

async function open(): Promise<Db> {
  memoryDb = await openAppDatabase(":memory:");
  return memoryDb;
}

test("a day fetched before it settled is fetched again; a settled day is not", async () => {
  const conn = await open();
  // Settled once the day has ended and two more days passed: 8/17 -> 8/20 00:00Z.
  await markVolumeDaysFetched(conn, "amp", ["2026-08-17"], "2026-08-20T00:00:00.000Z");
  await markVolumeDaysFetched(conn, "amp", ["2026-08-18"], "2026-08-20T00:00:00.000Z");
  await markVolumeDaysFetched(conn, "amp", ["2026-08-19"], "2026-08-20T09:00:00.000Z");
  expect(await missingVolumeDays(conn, "amp", settleWindow, new Date("2026-08-30T00:00:00Z"))).toEqual([
    "2026-08-18",
    "2026-08-19",
    "2026-08-20",
  ]);
});

test("an unsettled day fetched within the last few hours is not refetched yet", async () => {
  const conn = await open();
  await markVolumeDaysFetched(conn, "amp", ["2026-08-19"], "2026-08-20T09:00:00.000Z");
  const soon = new Date("2026-08-20T12:00:00Z");
  const later = new Date("2026-08-20T16:00:00Z");
  expect(await missingVolumeDays(conn, "amp", { start: "2026-08-19", end: "2026-08-19" }, soon)).toEqual([]);
  expect(await missingVolumeDays(conn, "amp", { start: "2026-08-19", end: "2026-08-19" }, later)).toEqual([
    "2026-08-19",
  ]);
});

test("cached App Intel days from an older source are dropped once, then kept", async () => {
  const conn = await open();
  const fetchedAt = "2026-08-30T00:00:00.000Z";
  await putVolumeDaily(conn, [
    { source: "ai", repo: "r", eventName: "e", day: "2026-08-17", count: 5, fetchedAt },
    { source: "amp", repo: "r", eventName: "e", day: "2026-08-17", count: 6, fetchedAt },
  ]);
  await markVolumeDaysFetched(conn, "ai", ["2026-08-17"], fetchedAt);
  await markVolumeDaysFetched(conn, "amp", ["2026-08-17"], fetchedAt);

  expect(await missingVolumeDays(conn, "ai", settleWindow)).toEqual(["2026-08-17", "2026-08-18", "2026-08-19", "2026-08-20"]);
  const left = await listVolumeDaily(conn, settleWindow);
  expect(left.map((row) => row.source)).toEqual(["amp"]);
  expect(await missingVolumeDays(conn, "amp", settleWindow)).toEqual(["2026-08-18", "2026-08-19", "2026-08-20"]);

  await markVolumeDaysFetched(conn, "ai", ["2026-08-17"], fetchedAt);
  expect(await missingVolumeDays(conn, "ai", settleWindow)).toEqual(["2026-08-18", "2026-08-19", "2026-08-20"]);
  const marker = (await conn`SELECT value FROM meta WHERE key = 'ai_source'`) as Array<{ value: string }>;
  expect(marker[0]?.value).toBe(AI_SOURCE_VERSION);
});
