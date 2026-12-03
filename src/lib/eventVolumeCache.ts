import type { Db } from "./db";
import { eachUtcDate, type DayWindow } from "./volumeWindow";

export type VolumeSource = "amp" | "ai";

export type VolumeDailyRow = {
  source: VolumeSource;
  repo: string;
  eventName: string;
  day: string;
  count: number;
  fetchedAt: string;
};

type DailyDbRow = {
  source: VolumeSource;
  repo: string;
  event_name: string;
  day: string;
  count: number;
  fetched_at: string;
};

function fromDb(row: DailyDbRow): VolumeDailyRow {
  return {
    source: row.source,
    repo: row.repo,
    eventName: row.event_name,
    day: row.day,
    count: Number(row.count),
    fetchedAt: row.fetched_at,
  };
}

export async function markVolumeDaysFetched(
  db: Db,
  source: VolumeSource,
  days: string[],
  fetchedAt: string,
): Promise<void> {
  if (days.length === 0) return;
  await db.begin(async (tx) => {
    for (const day of days) {
      await tx`INSERT INTO event_volume_day (source, day, fetched_at)
        VALUES (${source}, ${day}, ${fetchedAt})
        ON CONFLICT(source, day) DO UPDATE SET fetched_at = excluded.fetched_at`;
    }
  });
}

/** A day's counts keep changing while events arrive late, so it counts as settled only this long after it ends. */
export const SETTLE_DAYS = 2;

/** Bump when App Intel counts come from a different table or basis; cached App Intel days are then refetched. */
export const AI_SOURCE_VERSION = "events_v1";

/** An unsettled day is refetched at most this often, so opening the page doesn't start a job every time. */
export const REFETCH_AFTER_MS = 6 * 60 * 60 * 1000;

function settledAfter(day: string): string {
  const at = new Date(`${day}T00:00:00Z`);
  at.setUTCDate(at.getUTCDate() + 1 + SETTLE_DAYS);
  return at.toISOString();
}

/** Drops cached App Intel days once when they came from an older source, so they refetch on demand. */
async function ensureAiSourceVersion(db: Db): Promise<void> {
  const rows = (await db`SELECT value FROM meta WHERE key = 'ai_source'`) as Array<{ value: string }>;
  if (rows[0]?.value === AI_SOURCE_VERSION) return;
  await db.begin(async (tx) => {
    await tx`DELETE FROM event_volume_daily WHERE source = 'ai'`;
    await tx`DELETE FROM event_volume_day WHERE source = 'ai'`;
    await tx`INSERT INTO meta (key, value) VALUES ('ai_source', ${AI_SOURCE_VERSION})
      ON CONFLICT(key) DO UPDATE SET value = excluded.value`;
  });
}

/** Days never fetched, or fetched before they settled (late events still arriving) and not recently. */
export async function missingVolumeDays(
  db: Db,
  source: VolumeSource,
  window: DayWindow,
  now: Date = new Date(),
): Promise<string[]> {
  if (source === "ai") await ensureAiSourceVersion(db);
  const rows = (await db`SELECT day, fetched_at FROM event_volume_day
    WHERE source = ${source} AND day >= ${window.start} AND day <= ${window.end}`) as Array<{
    day: string;
    fetched_at: string;
  }>;
  const recent = new Date(now.getTime() - REFETCH_AFTER_MS).toISOString();
  const keep = (row: { day: string; fetched_at: string }) =>
    row.fetched_at >= settledAfter(row.day) || row.fetched_at >= recent;
  const settled = new Set(rows.filter(keep).map((row) => row.day));
  return eachUtcDate(window).filter((day) => !settled.has(day));
}

/** Postgres allows 65,535 parameters per statement; six columns per row. */
const INSERT_BATCH = 1000;

export async function putVolumeDaily(db: Db, rows: VolumeDailyRow[]): Promise<void> {
  if (rows.length === 0) return;
  await db.begin(async (tx) => {
    for (let at = 0; at < rows.length; at += INSERT_BATCH) {
      const batch = rows.slice(at, at + INSERT_BATCH).map((row) => ({
        source: row.source,
        repo: row.repo,
        event_name: row.eventName,
        day: row.day,
        count: row.count,
        fetched_at: row.fetchedAt,
      }));
      await tx`INSERT INTO event_volume_daily ${tx(batch)}
        ON CONFLICT(source, repo, event_name, day) DO UPDATE SET
          count = excluded.count,
          fetched_at = excluded.fetched_at`;
    }
  });
}

export type EventDayVolume = {
  date: string;
  amp: number;
  ai: number | null;
};

export function eventVolumeSeries(
  window: DayWindow,
  rows: Array<Pick<VolumeDailyRow, "source" | "day" | "count">>,
  hasAi: boolean,
): EventDayVolume[] {
  return eachUtcDate(window).map((date) => ({
    date,
    amp: rows.filter((row) => row.source === "amp" && row.day === date).reduce((sum, row) => sum + row.count, 0),
    ai: hasAi
      ? rows.filter((row) => row.source === "ai" && row.day === date).reduce((sum, row) => sum + row.count, 0)
      : null,
  }));
}

export async function listEventVolumeDaily(
  db: Db,
  repo: string,
  eventName: string,
  window: DayWindow,
): Promise<VolumeDailyRow[]> {
  const rows = (await db`SELECT source, repo, event_name, day, count, fetched_at
    FROM event_volume_daily
    WHERE repo = ${repo} AND event_name = ${eventName} AND day >= ${window.start} AND day <= ${window.end}
    ORDER BY source, day`) as DailyDbRow[];
  return rows.map(fromDb);
}

export async function listRepoVolumeDaily(db: Db, repo: string, window: DayWindow): Promise<VolumeDailyRow[]> {
  const rows = (await db`SELECT source, repo, event_name, day, count, fetched_at
    FROM event_volume_daily
    WHERE repo = ${repo} AND day >= ${window.start} AND day <= ${window.end}
    ORDER BY event_name, source, day`) as DailyDbRow[];
  return rows.map(fromDb);
}

export async function listVolumeDaily(db: Db, window: DayWindow): Promise<VolumeDailyRow[]> {
  const rows = (await db`SELECT source, repo, event_name, day, count, fetched_at
    FROM event_volume_daily
    WHERE day >= ${window.start} AND day <= ${window.end}
    ORDER BY source, repo, event_name, day`) as DailyDbRow[];
  return rows.map(fromDb);
}
