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

export async function missingVolumeDays(db: Db, source: VolumeSource, window: DayWindow): Promise<string[]> {
  const rows = (await db`SELECT day FROM event_volume_day
    WHERE source = ${source} AND day >= ${window.start} AND day <= ${window.end}`) as Array<{ day: string }>;
  const fetched = new Set(rows.map((row) => row.day));
  return eachUtcDate(window).filter((day) => !fetched.has(day));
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
