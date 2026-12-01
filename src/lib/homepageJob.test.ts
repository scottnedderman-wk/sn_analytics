import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openAppDatabase } from "./db";
import { missingVolumeDays } from "./eventVolumeCache";
import { readHomepageJob, resumeHomepageRefresh } from "./homepageJob";
import type { DashboardData } from "./model";

async function tmpDb() {
  const dir = mkdtempSync(join(tmpdir(), "sn-analytics-"));
  const db = await openAppDatabase(join(dir, "app.sqlite"));
  return { dir, db };
}

test("resumeHomepageRefresh continues a running job and does not start a second one", async () => {
  const { dir, db } = await tmpDb();
  try {
    const data: DashboardData = { provenance: "t", repos: [] };
    const at = "2026-08-20T00:00:00.000Z";
    await db`INSERT INTO homepage_refresh_job (
         id, status, window_start, window_end, completed, total, message, error, started_at, updated_at, finished_at
       ) VALUES (1, 'running', '2026-08-17', '2026-08-18', 0, 0, 'Preparing refresh…', NULL, ${at}, ${at}, NULL)`;
    let reads = 0;
    const deps = {
      db,
      readData: () => {
        reads += 1;
        return data;
      },
      now: () => new Date("2026-08-20T16:00:00Z"),
    };
    await resumeHomepageRefresh(deps);
    await resumeHomepageRefresh(deps);
    for (let i = 0; i < 100 && (await readHomepageJob(db)).status === "running"; i++) {
      await Bun.sleep(5);
    }
    const job = await readHomepageJob(db);
    expect(job.status).toBe("done");
    expect(job.message).toBe("Volumes ready");
    expect(reads).toBe(1);
    expect(await missingVolumeDays(db, "amp", { start: "2026-08-17", end: "2026-08-18" })).toEqual([]);
    expect(await missingVolumeDays(db, "ai", { start: "2026-08-17", end: "2026-08-18" })).toEqual([]);
  } finally {
    await db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
