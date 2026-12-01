import type { Db } from "./db";
import type { EventAnalysis } from "./eventAnalysis";
import type { DayWindow } from "./volumeWindow";

export async function putEventAnalysis(
  db: Db,
  repo: string,
  eventName: string,
  analysis: EventAnalysis,
  fetchedAt: string,
): Promise<void> {
  const json = JSON.stringify(analysis);
  await db`INSERT INTO event_analysis (repo, event_name, day, result_json, fetched_at)
    VALUES (${repo}, ${eventName}, ${analysis.day}, ${json}, ${fetchedAt})
    ON CONFLICT(repo, event_name, day) DO UPDATE SET
      result_json = excluded.result_json,
      fetched_at = excluded.fetched_at`;
}

function analysisFromJson(json: string): EventAnalysis | null {
  try {
    const parsed = JSON.parse(json) as EventAnalysis;
    return Array.isArray(parsed.sections) ? parsed : null;
  } catch {
    return null;
  }
}

export async function cachedAnalysisEventNames(db: Db, repo: string, window: DayWindow): Promise<string[]> {
  const rows = (await db`SELECT event_name, result_json
    FROM event_analysis
    WHERE repo = ${repo} AND day >= ${window.start} AND day <= ${window.end}
    ORDER BY day DESC`) as { event_name: string; result_json: string }[];
  const seen = new Set<string>();
  const names: string[] = [];
  for (const row of rows) {
    if (seen.has(row.event_name)) continue;
    seen.add(row.event_name);
    if (analysisFromJson(row.result_json)) names.push(row.event_name);
  }
  return names.sort((a, b) => a.localeCompare(b));
}

export async function findEventAnalysis(
  db: Db,
  repo: string,
  eventName: string,
  window: DayWindow,
): Promise<EventAnalysis | null> {
  const [row] = (await db`SELECT result_json
    FROM event_analysis
    WHERE repo = ${repo} AND event_name = ${eventName} AND day >= ${window.start} AND day <= ${window.end}
    ORDER BY day DESC
    LIMIT 1`) as { result_json: string }[];
  if (!row) return null;
  return analysisFromJson(row.result_json);
}

export async function loadCachedEventAnalysis(
  db: Db,
  repo: string,
  eventName: string,
  window: DayWindow,
  load: () => Promise<EventAnalysis>,
  now: () => string = () => new Date().toISOString(),
): Promise<EventAnalysis> {
  const cached = await findEventAnalysis(db, repo, eventName, window);
  if (cached) return cached;
  const started = Date.now();
  const analysis = await load();
  const recorded = { ...analysis, durationMs: Date.now() - started };
  await putEventAnalysis(db, repo, eventName, recorded, now());
  return recorded;
}
