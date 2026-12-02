import { afterAll, beforeAll, expect, test } from "bun:test";
import {
  addStakeholder,
  ensureCatalogSchema,
  importSeedIfEmpty,
  loadSeedFromPg,
  parseStakeholderPatch,
  removeStakeholder,
  setEventDisabled,
  updateStakeholder,
} from "./catalogDb";
import { seedJsonUrl } from "./dataPath";
import type { SeedData } from "./seed";

test("parseStakeholderPatch validates and normalises input", () => {
  expect(parseStakeholderPatch({ approved: true })).toEqual({ approved: true });
  expect(parseStakeholderPatch({ name: "  Ann  ", email: "" })).toEqual({ name: "Ann", email: null });
  expect(parseStakeholderPatch({ role: "boss" })).toBe("role must be primary, developer or product");
  expect(parseStakeholderPatch({ approved: "yes" })).toBe("approved must be a boolean");
  expect(parseStakeholderPatch({ name: 5 })).toBe("name must be a string or null");
  expect(parseStakeholderPatch(null)).toBe("body must be an object");
});

// Integration tests need a throwaway Postgres: TEST_DATABASE_URL=postgres://postgres@localhost:54329/snt
const url = process.env.TEST_DATABASE_URL;
const pg = url ? test : test.skip;
const sql = url ? new Bun.SQL(url) : (null as unknown as Bun.SQL);

beforeAll(async () => {
  if (!url) return;
  await sql`DROP TABLE IF EXISTS catalog_change, catalog_stakeholder, catalog_event, catalog_repo`;
  await ensureCatalogSchema(sql);
});
afterAll(async () => {
  if (url) await sql.close();
});

pg("import is one-time and round-trips the whole seed catalog", async () => {
  const seed = (await Bun.file(seedJsonUrl).json()) as SeedData;
  expect(await importSeedIfEmpty(sql, seed)).toBe(true);
  expect(await importSeedIfEmpty(sql, seed)).toBe(false);
  const loaded = await loadSeedFromPg(sql);
  const strip = (d: unknown) => JSON.parse(JSON.stringify(d, (k, v) => (k === "id" || (k === "disabled" && v === false) ? undefined : v)));
  const norm = (d: SeedData) => ({ repos: d.repos.map((r) => ({ ...r, team: r.team ?? null })) });
  expect(strip(loaded)).toEqual(strip(norm(seed)));
  expect(loaded.repos.every((r) => r.stakeholders?.every((s) => typeof s.id === "number") ?? true)).toBe(true);
});

pg("update, add and remove stakeholders, each logged", async () => {
  const loaded = await loadSeedFromPg(sql);
  const repo = loaded.repos.find((r) => r.stakeholders?.length)!;
  const first = repo.stakeholders![0]!;

  const updated = await updateStakeholder(sql, repo.repo, first.id!, { approved: true, name: "Renamed" }, "tester");
  expect(updated).toMatchObject({ id: first.id, name: "Renamed", approved: true });
  expect(await updateStakeholder(sql, "no-such-repo", first.id!, { approved: true }, "tester")).toBeNull();

  const added = await addStakeholder(sql, repo.repo, { role: "developer", name: "New Dev" }, "tester");
  expect(added).toMatchObject({ name: "New Dev", role: "developer", approved: false });
  expect(await addStakeholder(sql, "no-such-repo", { role: "product" }, "tester")).toBeNull();

  const after = (await loadSeedFromPg(sql)).repos.find((r) => r.repo === repo.repo)!;
  expect(after.stakeholders!.at(-1)).toMatchObject({ name: "New Dev" });
  expect(after.stakeholders![0]).toMatchObject({ approved: true });

  expect(await removeStakeholder(sql, repo.repo, added!.id!, "tester")).toBe(true);
  expect(await removeStakeholder(sql, repo.repo, added!.id!, "tester")).toBe(false);

  const log = (await sql`SELECT action, actor FROM catalog_change WHERE actor = 'tester' ORDER BY id`) as {
    action: string;
    actor: string;
  }[];
  expect(log.map((l) => l.action)).toEqual(["update_stakeholder", "add_stakeholder", "remove_stakeholder"]);
});

pg("disabling an event is persisted, logged, idempotent, and survives re-running the schema", async () => {
  const repo = (await loadSeedFromPg(sql)).repos.find((r) => r.events.length > 1)!;
  const [first, second] = repo.events;
  expect(first!.disabled).toBe(false);

  expect(await setEventDisabled(sql, repo.repo, first!.name, true, "tester")).toBe(true);
  expect(await setEventDisabled(sql, repo.repo, first!.name, true, "tester")).toBe(true);
  expect(await setEventDisabled(sql, repo.repo, "No Such Event", true, "tester")).toBe(false);
  expect(await setEventDisabled(sql, "no-such-repo", first!.name, true, "tester")).toBe(false);

  await ensureCatalogSchema(sql);
  const events = (await loadSeedFromPg(sql)).repos.find((r) => r.repo === repo.repo)!.events;
  expect(events.find((e) => e.name === first!.name)?.disabled).toBe(true);
  expect(events.find((e) => e.name === second!.name)?.disabled).toBe(false);

  expect(await setEventDisabled(sql, repo.repo, first!.name, false, "tester")).toBe(true);
  const log = (await sql`SELECT action FROM catalog_change
    WHERE actor = 'tester' AND action LIKE '%_event' ORDER BY id`) as { action: string }[];
  expect(log.map((l) => l.action)).toEqual(["disable_event", "enable_event"]);
});
