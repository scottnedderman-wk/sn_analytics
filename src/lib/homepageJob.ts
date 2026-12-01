import type { Db } from "./db";
import { listVolumeDaily, missingVolumeDays } from "./eventVolumeCache";
import { applyVolumeDaily } from "./homepageVolumes";
import {
  readDashboardFile,
  refreshHomepageData,
  type HomepageRefreshDeps,
  type RefreshProgress,
} from "./homepageRefresh";
import type { DashboardData } from "./model";
import type { DayWindow } from "./volumeWindow";

export type HomepageJobStatus = "idle" | "running" | "done" | "error";

export type HomepageJob = {
  status: HomepageJobStatus;
  window: DayWindow | null;
  completed: number;
  total: number;
  message: string;
  error: string | null;
  startedAt: string | null;
  updatedAt: string | null;
  finishedAt: string | null;
};

type JobRow = {
  status: string;
  window_start: string | null;
  window_end: string | null;
  completed: number;
  total: number;
  message: string;
  error: string | null;
  started_at: string | null;
  updated_at: string | null;
  finished_at: string | null;
};

const runners = new WeakMap<Db, Promise<void>>();

function idleJob(): HomepageJob {
  return {
    status: "idle",
    window: null,
    completed: 0,
    total: 0,
    message: "",
    error: null,
    startedAt: null,
    updatedAt: null,
    finishedAt: null,
  };
}

function mapJob(row: JobRow | null | undefined): HomepageJob {
  if (!row) return idleJob();
  const status: HomepageJobStatus =
    row.status === "running" || row.status === "done" || row.status === "error" ? row.status : "idle";
  return {
    status,
    window: row.window_start && row.window_end ? { start: row.window_start, end: row.window_end } : null,
    completed: Number(row.completed),
    total: Number(row.total),
    message: row.message,
    error: row.error,
    startedAt: row.started_at,
    updatedAt: row.updated_at,
    finishedAt: row.finished_at,
  };
}

export async function readHomepageJob(db: Db): Promise<HomepageJob> {
  const [row] = (await db`SELECT status, window_start, window_end, completed, total, message, error,
      started_at, updated_at, finished_at
    FROM homepage_refresh_job WHERE id = 1`) as JobRow[];
  return mapJob(row);
}

async function saveJob(db: Db, job: HomepageJob): Promise<void> {
  await db`INSERT INTO homepage_refresh_job (
      id, status, window_start, window_end, completed, total, message, error, started_at, updated_at, finished_at
    ) VALUES (1, ${job.status}, ${job.window?.start ?? null}, ${job.window?.end ?? null}, ${job.completed},
      ${job.total}, ${job.message}, ${job.error}, ${job.startedAt}, ${job.updatedAt}, ${job.finishedAt})
    ON CONFLICT(id) DO UPDATE SET
      status = excluded.status,
      window_start = excluded.window_start,
      window_end = excluded.window_end,
      completed = excluded.completed,
      total = excluded.total,
      message = excluded.message,
      error = excluded.error,
      started_at = excluded.started_at,
      updated_at = excluded.updated_at,
      finished_at = excluded.finished_at`;
}

function stamp(deps: HomepageRefreshDeps): string {
  return (deps.now ?? (() => new Date()))().toISOString();
}

async function writeProgress(db: Db, progress: RefreshProgress, updatedAt: string): Promise<void> {
  await db`UPDATE homepage_refresh_job
    SET status = 'running', completed = ${progress.completed}, total = ${progress.total},
      message = ${progress.message}, updated_at = ${updatedAt}
    WHERE id = 1`;
}

async function finishJob(
  db: Db,
  status: "done" | "error",
  message: string,
  error: string | null,
  at: string,
): Promise<HomepageJob> {
  const current = await readHomepageJob(db);
  await saveJob(db, {
    ...current,
    status,
    message,
    error,
    updatedAt: at,
    finishedAt: at,
  });
  return readHomepageJob(db);
}

async function runHomepageRefresh(deps: HomepageRefreshDeps): Promise<void> {
  const at = () => stamp(deps);
  try {
    await refreshHomepageData({
      ...deps,
      onProgress: async (progress) => {
        await writeProgress(deps.db, progress, at());
        console.log(`homepage ${progress.completed}/${progress.total} ${progress.message}`);
      },
    });
    await finishJob(deps.db, "done", "Volumes ready", null, at());
    console.log("homepage refresh finished");
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await finishJob(deps.db, "error", "Refresh failed", message, at());
    console.log(`homepage refresh failed: ${message.slice(0, 300)}`);
  }
}

function track(db: Db, deps: HomepageRefreshDeps): void {
  const run = runHomepageRefresh(deps).finally(() => {
    runners.delete(db);
  });
  runners.set(db, run);
}

export async function beginHomepageRefresh(
  deps: HomepageRefreshDeps,
): Promise<{ job: HomepageJob; data?: DashboardData }> {
  const current = await readHomepageJob(deps.db);
  if (current.status === "running") return { job: current };

  const missingAmp = await missingVolumeDays(deps.db, "amp", deps.window);
  const missingAi = await missingVolumeDays(deps.db, "ai", deps.window);
  const startedAt = stamp(deps);
  await saveJob(deps.db, {
    status: "running",
    window: deps.window,
    completed: 0,
    total: 0,
    message: missingAmp.length || missingAi.length ? "Preparing refresh…" : "Loading cached volumes",
    error: null,
    startedAt,
    updatedAt: startedAt,
    finishedAt: null,
  });

  if (!missingAmp.length && !missingAi.length) {
    try {
      const data = await refreshHomepageData(deps);
      return { job: await finishJob(deps.db, "done", "Loaded from cache", null, stamp(deps)), data };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return { job: await finishJob(deps.db, "error", "Refresh failed", message, stamp(deps)) };
    }
  }

  track(deps.db, deps);
  return { job: await readHomepageJob(deps.db) };
}

export async function resumeHomepageRefresh(deps: Omit<HomepageRefreshDeps, "window">): Promise<void> {
  const job = await readHomepageJob(deps.db);
  if (job.status !== "running" || !job.window) return;
  if (runners.has(deps.db)) return;
  track(deps.db, { ...deps, window: job.window });
}

export async function loadCachedHomepageData(deps: HomepageRefreshDeps): Promise<DashboardData> {
  const readData = deps.readData ?? readDashboardFile;
  const job = await readHomepageJob(deps.db);
  const refreshedAt = job.finishedAt ?? stamp(deps);
  const data = await readData();
  return applyVolumeDaily(data, await listVolumeDaily(deps.db, deps.window), deps.window, refreshedAt);
}
