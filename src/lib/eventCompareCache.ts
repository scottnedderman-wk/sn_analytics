import type { Db } from "./db";
import {
  type CompareSnapshot,
  type EventContract,
  type SnapshotField,
} from "./eventCompare";

export type CachedCompare = {
  repo: string;
  eventName: string;
  snapshot: CompareSnapshot | null;
  refreshedAt: string | null;
  lastError: string | null;
};

export function pendingSnapshot(contract: EventContract, window: { start: string; end: string }): CompareSnapshot {
  const fields: SnapshotField[] = contract.fields.map((f) => ({
    key: f.key,
    aiColumn: f.aiColumn,
    aiType: f.aiType,
    ampColumn: f.ampColumn,
    ampType: f.ampType,
    present: f.present,
    typeCompatible: f.typeCompatible,
    aiFill: null,
    ampFill: null,
  }));
  return { version: 1, window, volume: { ai: null, amp: null }, fields };
}

function parseSnapshot(json: string): CompareSnapshot | null {
  try {
    const v = JSON.parse(json) as CompareSnapshot;
    if (v?.version !== 1) return null;
    return v;
  } catch {
    return null;
  }
}

export async function listCompareCache(db: Db, repo: string): Promise<CachedCompare[]> {
  const rows = (await db`SELECT repo, event_name, snapshot_json, refreshed_at, last_error
    FROM event_compare WHERE repo = ${repo}`) as Array<{
    repo: string;
    event_name: string;
    snapshot_json: string;
    refreshed_at: string | null;
    last_error: string | null;
  }>;
  return rows.map((r) => ({
    repo: r.repo,
    eventName: r.event_name,
    snapshot: parseSnapshot(r.snapshot_json),
    refreshedAt: r.refreshed_at,
    lastError: r.last_error,
  }));
}

export async function getCompareCache(db: Db, repo: string, eventName: string): Promise<CachedCompare | undefined> {
  return (await listCompareCache(db, repo)).find((r) => r.eventName === eventName);
}

export async function putCompareCache(db: Db, row: CachedCompare): Promise<void> {
  const snapshot = row.snapshot ?? { version: 1 as const, window: { start: "", end: "" }, volume: { ai: null, amp: null }, fields: [] };
  const json = JSON.stringify(snapshot);
  await db`INSERT INTO event_compare (repo, event_name, snapshot_json, refreshed_at, last_error)
    VALUES (${row.repo}, ${row.eventName}, ${json}, ${row.refreshedAt}, ${row.lastError})
    ON CONFLICT(repo, event_name) DO UPDATE SET
      snapshot_json = excluded.snapshot_json,
      refreshed_at = excluded.refreshed_at,
      last_error = excluded.last_error`;
}
