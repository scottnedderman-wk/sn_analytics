import { existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname } from "node:path";
import type { Database } from "bun:sqlite";
import { S3Client } from "bun";

/**
 * Bucket-backed persistence for the SQLite file. The pod filesystem is ephemeral, so we
 * restore the file on startup (only when missing) and upload consistent snapshots whenever
 * the database has changed. Assumes a single replica.
 */

export type SyncEnv = {
  BUCKET_NAME?: string;
  BUCKET_KEY?: string;
  BUCKET_ENDPOINT?: string;
  AWS_REGION?: string;
};

export type BucketConfig = {
  bucket: string;
  key: string;
  region?: string;
  endpoint?: string;
};

export const DEFAULT_SYNC_KEY = "sn-analytics/app.sqlite";
export const DEFAULT_SYNC_INTERVAL_MS = 5 * 60 * 1000;

/** Minimal storage surface so tests can swap in an in-memory fake. */
export type ObjectStore = {
  read(key: string): Promise<Uint8Array | null>;
  write(key: string, data: Uint8Array): Promise<void>;
};

/** Returns null when no bucket is configured (local dev): sync becomes a no-op. */
export function bucketConfigFromEnv(env: SyncEnv = process.env as SyncEnv): BucketConfig | null {
  const bucket = env.BUCKET_NAME?.trim();
  if (!bucket) return null;
  return {
    bucket,
    key: env.BUCKET_KEY?.trim() || DEFAULT_SYNC_KEY,
    region: env.AWS_REGION?.trim() || undefined,
    endpoint: env.BUCKET_ENDPOINT?.trim() || undefined,
  };
}

export function s3Store(config: BucketConfig): ObjectStore {
  const client = new S3Client({
    bucket: config.bucket,
    region: config.region,
    endpoint: config.endpoint,
  });
  return {
    async read(key) {
      const file = client.file(key);
      if (!(await file.exists())) return null;
      return new Uint8Array(await file.arrayBuffer());
    },
    async write(key, data) {
      await client.write(key, data);
    },
  };
}

/** Download the snapshot if the local file is missing. Returns true when a file was restored. */
export async function restoreIfMissing(
  sqlitePath: string,
  store: ObjectStore,
  key: string,
): Promise<boolean> {
  if (existsSync(sqlitePath)) return false;
  const data = await store.read(key);
  if (!data) return false;
  mkdirSync(dirname(sqlitePath), { recursive: true });
  await Bun.write(sqlitePath, data);
  return true;
}

/** Write a consistent copy of the live database and upload it. */
export async function uploadSnapshot(
  db: Database,
  sqlitePath: string,
  store: ObjectStore,
  key: string,
): Promise<void> {
  const tmp = `${sqlitePath}.snapshot`;
  rmSync(tmp, { force: true });
  try {
    db.run(`VACUUM INTO '${tmp.replaceAll("'", "''")}'`);
    await store.write(key, new Uint8Array(await Bun.file(tmp).arrayBuffer()));
  } finally {
    rmSync(tmp, { force: true });
  }
}

export type DbSync = {
  /** Upload now if anything changed since the last upload. Returns true if uploaded. */
  syncNow(): Promise<boolean>;
  stop(): void;
};

function totalChanges(db: Database): number {
  const row = db.query("SELECT total_changes() AS c").get() as { c: number } | null;
  return row?.c ?? 0;
}

/**
 * Periodically uploads snapshots, skipping ticks where nothing changed. The change counter is
 * per-connection, which is correct because the app uses one connection.
 */
export function startDbSync(opts: {
  db: Database;
  sqlitePath: string;
  store: ObjectStore;
  key: string;
  intervalMs?: number;
  onError?: (err: unknown) => void;
}): DbSync {
  const { db, sqlitePath, store, key } = opts;
  const onError = opts.onError ?? ((err) => console.error("[dbSync] upload failed:", err));
  // Start from the post-open count so schema setup alone doesn't force an upload.
  let lastUploaded = totalChanges(db);
  let inFlight: Promise<boolean> | null = null;

  async function run(): Promise<boolean> {
    const current = totalChanges(db);
    if (current === lastUploaded) return false;
    try {
      await uploadSnapshot(db, sqlitePath, store, key);
      lastUploaded = current;
      return true;
    } catch (err) {
      onError(err);
      return false;
    }
  }

  function syncNow(): Promise<boolean> {
    // Serialize: VACUUM INTO uses a fixed temp path.
    inFlight = (inFlight ?? Promise.resolve(false)).then(run, run);
    return inFlight;
  }

  const timer = setInterval(() => void syncNow(), opts.intervalMs ?? DEFAULT_SYNC_INTERVAL_MS);
  timer.unref?.();

  return { syncNow, stop: () => clearInterval(timer) };
}
