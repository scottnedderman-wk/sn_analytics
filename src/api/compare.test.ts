import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openAppDatabase } from "@/lib/db";
import { GEL_CONTRACT, type CompareSnapshot } from "@/lib/eventCompare";
import { pendingSnapshot, putCompareCache } from "@/lib/eventCompareCache";
import type { FetchImpl } from "@/lib/snowflakeEvents";
import { compareGetResponse, compareRoutes, decodeRouteParam } from "./compare";

async function tmpDb() {
  const dir = mkdtempSync(join(tmpdir(), "sn-analytics-"));
  const db = await openAppDatabase(join(dir, "app.sqlite"));
  return { dir, db };
}

const window = { start: "2026-08-19", end: "2026-08-25" };

test("compareGetResponse returns cached rows for repo only", async () => {
  const { dir, db } = await tmpDb();
  try {
    const snap: CompareSnapshot = {
      version: 1,
      window,
      volume: { ai: null, amp: 12 },
      fields: pendingSnapshot(GEL_CONTRACT, window).fields,
    };
    await putCompareCache(db, {
      repo: "wdesk_sdk",
      eventName: GEL_CONTRACT.eventName,
      snapshot: snap,
      refreshedAt: "2026-08-26T00:00:00.000Z",
      lastError: null,
    });

    expect((await compareGetResponse(db, "wdesk_sdk")).rows[0]!.eventName).toBe(
      GEL_CONTRACT.eventName,
    );
    expect((await compareGetResponse(db, "w_outline")).rows).toEqual([]);
  } finally {
    await db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("decodeRouteParam is safe for already-decoded values and stray %", async () => {
  expect(decodeRouteParam("General%20Experience%20Loading")).toBe("General Experience Loading");
  expect(decodeRouteParam("General Experience Loading")).toBe("General Experience Loading");
  expect(decodeRouteParam("100%")).toBe("100%");
});

test("per-event refresh handler rejects wrong repo and accepts GEL at the guard", async () => {
  const { dir, db } = await tmpDb();
  try {
    const fetchImpl: FetchImpl = async () => {
      throw new Error("no network");
    };
    const POST = compareRoutes(db, {
      credsFromEnv: () => ({ pat: "tok" }),
      fetchImpl,
    })["/api/compare/:repo/events/:eventName/refresh"].POST;

    const wrong = await POST({ params: { repo: "w_outline", eventName: GEL_CONTRACT.eventName } });
    expect(wrong.status).toBe(500);
    expect(await wrong.json()).toEqual({
      error: `${GEL_CONTRACT.eventName} does not belong to w_outline`,
    });

    const ok = await POST({ params: { repo: "wdesk_sdk", eventName: GEL_CONTRACT.eventName } });
    expect(ok.status).toBe(200);
    const body = (await ok.json()) as { rows: Array<{ eventName: string }>; error?: string };
    expect(body.error).toBeUndefined();
    expect(body.rows[0]!.eventName).toBe(GEL_CONTRACT.eventName);
  } finally {
    await db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
