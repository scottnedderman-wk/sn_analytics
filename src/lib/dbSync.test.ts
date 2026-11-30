import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";
import {
  bucketConfigFromEnv,
  DEFAULT_SYNC_KEY,
  restoreIfMissing,
  startDbSync,
  uploadSnapshot,
  type ObjectStore,
} from "./dbSync";

function memoryStore(): ObjectStore & { objects: Map<string, Uint8Array>; writes: number } {
  const objects = new Map<string, Uint8Array>();
  const store = {
    objects,
    writes: 0,
    async read(key: string) {
      return objects.get(key) ?? null;
    },
    async write(key: string, data: Uint8Array) {
      store.writes++;
      objects.set(key, data);
    },
  };
  return store;
}

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "dbsync-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

test("bucketConfigFromEnv is null without BUCKET_NAME", () => {
  expect(bucketConfigFromEnv({})).toBeNull();
  expect(bucketConfigFromEnv({ BUCKET_NAME: "  " })).toBeNull();
});

test("bucketConfigFromEnv reads env with defaults", () => {
  expect(bucketConfigFromEnv({ BUCKET_NAME: "b", AWS_REGION: "us-east-1" })).toEqual({
    bucket: "b",
    key: DEFAULT_SYNC_KEY,
    region: "us-east-1",
    endpoint: undefined,
  });
});

test("restoreIfMissing downloads when file is absent", async () => {
  const store = memoryStore();
  store.objects.set("k", new TextEncoder().encode("hello"));
  const path = join(dir, "sub", "app.sqlite");
  expect(await restoreIfMissing(path, store, "k")).toBe(true);
  expect(await Bun.file(path).text()).toBe("hello");
});

test("restoreIfMissing leaves an existing file alone", async () => {
  const store = memoryStore();
  store.objects.set("k", new TextEncoder().encode("remote"));
  const path = join(dir, "app.sqlite");
  await Bun.write(path, "local");
  expect(await restoreIfMissing(path, store, "k")).toBe(false);
  expect(await Bun.file(path).text()).toBe("local");
});

test("restoreIfMissing is a no-op when the bucket has no snapshot", async () => {
  const path = join(dir, "app.sqlite");
  expect(await restoreIfMissing(path, memoryStore(), "k")).toBe(false);
  expect(existsSync(path)).toBe(false);
});

test("uploadSnapshot uploads a readable database and cleans up", async () => {
  const path = join(dir, "app.sqlite");
  const db = new Database(path, { create: true });
  db.run("CREATE TABLE t (v TEXT)");
  db.run("INSERT INTO t VALUES ('x')");
  const store = memoryStore();
  await uploadSnapshot(db, path, store, "k");
  expect(existsSync(`${path}.snapshot`)).toBe(false);

  const restored = join(dir, "restored.sqlite");
  await Bun.write(restored, store.objects.get("k")!);
  const copy = new Database(restored);
  expect(copy.query("SELECT v FROM t").get()).toEqual({ v: "x" });
});

test("startDbSync uploads only when the database changed", async () => {
  const path = join(dir, "app.sqlite");
  const db = new Database(path, { create: true });
  db.run("CREATE TABLE t (v TEXT)");
  const store = memoryStore();
  const sync = startDbSync({ db, sqlitePath: path, store, key: "k", intervalMs: 3_600_000 });

  expect(await sync.syncNow()).toBe(false);
  db.run("INSERT INTO t VALUES ('a')");
  expect(await sync.syncNow()).toBe(true);
  expect(await sync.syncNow()).toBe(false);
  expect(store.writes).toBe(1);
  sync.stop();
});

test("startDbSync retries after a failed upload", async () => {
  const path = join(dir, "app.sqlite");
  const db = new Database(path, { create: true });
  db.run("CREATE TABLE t (v TEXT)");
  const store = memoryStore();
  let fail = true;
  const flaky: ObjectStore = {
    read: store.read,
    write: async (k, d) => {
      if (fail) throw new Error("boom");
      await store.write(k, d);
    },
  };
  const errors: unknown[] = [];
  const sync = startDbSync({
    db,
    sqlitePath: path,
    store: flaky,
    key: "k",
    intervalMs: 3_600_000,
    onError: (e) => errors.push(e),
  });
  db.run("INSERT INTO t VALUES ('a')");
  expect(await sync.syncNow()).toBe(false);
  expect(errors).toHaveLength(1);
  fail = false;
  expect(await sync.syncNow()).toBe(true);
  sync.stop();
});
