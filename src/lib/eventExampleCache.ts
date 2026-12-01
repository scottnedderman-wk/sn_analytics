import type { Db } from "./db";
import type { EventSample, EventSampleSide } from "./eventSample";
import type { MigrationEvent } from "./model";
import type { DayWindow } from "./volumeWindow";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function exampleDay(sample: EventSample, fallback: string): string {
  const stamp = sample.amp?.eventTime ?? sample.ai?.eventTime ?? "";
  const day = stamp.slice(0, 10);
  return DAY.test(day) ? day : fallback;
}

function sideJson(side: EventSampleSide | null): string | null {
  return side ? JSON.stringify(side) : null;
}

function parseSide(json: string | null): EventSampleSide | null | undefined {
  if (!json) return null;
  const side = JSON.parse(json) as Partial<EventSampleSide>;
  if (!side.properties || typeof side.properties !== "object" || Array.isArray(side.properties)) return undefined;
  return side as EventSampleSide;
}

export async function putEventExample(
  db: Db,
  repo: string,
  eventName: string,
  day: string,
  sample: EventSample,
  fetchedAt: string,
): Promise<void> {
  const paired = sample.paired ? 1 : 0;
  const amp = sideJson(sample.amp);
  const ai = sideJson(sample.ai);
  await db`INSERT INTO event_examples (repo, event_name, day, paired, amp_json, ai_json, fetched_at)
    VALUES (${repo}, ${eventName}, ${day}, ${paired}, ${amp}, ${ai}, ${fetchedAt})
    ON CONFLICT(repo, event_name, day) DO UPDATE SET
      paired = excluded.paired,
      amp_json = excluded.amp_json,
      ai_json = excluded.ai_json,
      fetched_at = excluded.fetched_at`;
}

function sampleFromRow(row: { paired: number; amp_json: string | null; ai_json: string | null }): EventSample | null {
  const amp = parseSide(row.amp_json);
  const ai = parseSide(row.ai_json);
  if (amp === undefined || ai === undefined) return null;
  return { paired: Number(row.paired) === 1, amp, ai };
}

export async function cachedExampleEventNames(db: Db, repo: string, window: DayWindow): Promise<string[]> {
  const rows = (await db`SELECT event_name, paired, amp_json, ai_json
    FROM event_examples
    WHERE repo = ${repo} AND day >= ${window.start} AND day <= ${window.end}
    ORDER BY day DESC`) as {
    event_name: string;
    paired: number;
    amp_json: string | null;
    ai_json: string | null;
  }[];
  const seen = new Set<string>();
  const names: string[] = [];
  for (const row of rows) {
    if (seen.has(row.event_name)) continue;
    seen.add(row.event_name);
    const sample = sampleFromRow(row);
    if (sample?.amp || sample?.ai) names.push(row.event_name);
  }
  return names.sort((a, b) => a.localeCompare(b));
}

export async function findEventExample(
  db: Db,
  repo: string,
  eventName: string,
  window: DayWindow,
): Promise<EventSample | null> {
  const [row] = (await db`SELECT paired, amp_json, ai_json
    FROM event_examples
    WHERE repo = ${repo} AND event_name = ${eventName} AND day >= ${window.start} AND day <= ${window.end}
    ORDER BY day DESC
    LIMIT 1`) as { paired: number; amp_json: string | null; ai_json: string | null }[];
  if (!row) return null;
  return sampleFromRow(row);
}

export async function loadCachedEventSample(
  db: Db,
  repo: string,
  event: MigrationEvent,
  window: DayWindow,
  load: () => Promise<EventSample>,
  now: () => string = () => new Date().toISOString(),
): Promise<EventSample> {
  const cached = await findEventExample(db, repo, event.name, window);
  if (cached) return cached;
  const sample = await load();
  if (sample.amp || sample.ai) {
    await putEventExample(db, repo, event.name, exampleDay(sample, window.end), sample, now());
  }
  return sample;
}
