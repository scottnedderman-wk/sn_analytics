import type { RepoStakeholder, StakeholderRole } from "./model";
import { STAKEHOLDER_ROLES } from "./model";
import type { SeedData, SeedEvent, SeedRepo } from "./seed";

type Sql = Bun.SQL;

export async function ensureCatalogSchema(sql: Sql): Promise<void> {
  await sql`CREATE TABLE IF NOT EXISTS catalog_repo (
    repo text PRIMARY KEY,
    position int NOT NULL,
    pillar text,
    team text,
    url text
  )`;
  await sql`CREATE TABLE IF NOT EXISTS catalog_event (
    repo text NOT NULL REFERENCES catalog_repo(repo) ON DELETE CASCADE,
    position int NOT NULL,
    name text NOT NULL,
    legacy jsonb NOT NULL DEFAULT '[]',
    status text NOT NULL,
    ai_category text,
    ai_action text,
    ai_event text,
    ai_event_exclude jsonb,
    PRIMARY KEY (repo, position)
  )`;
  // Added after the first release: keeps existing rows (default: enabled).
  await sql`ALTER TABLE catalog_event ADD COLUMN IF NOT EXISTS disabled boolean NOT NULL DEFAULT false`;
  await sql`CREATE TABLE IF NOT EXISTS catalog_stakeholder (
    id bigserial PRIMARY KEY,
    repo text NOT NULL REFERENCES catalog_repo(repo) ON DELETE CASCADE,
    position int NOT NULL,
    name text,
    email text,
    role text NOT NULL CHECK (role IN ('primary', 'developer', 'product')),
    approved boolean NOT NULL DEFAULT false,
    updated_at timestamptz NOT NULL DEFAULT now()
  )`;
  await sql`CREATE INDEX IF NOT EXISTS catalog_stakeholder_repo ON catalog_stakeholder (repo, position)`;
  await sql`CREATE TABLE IF NOT EXISTS catalog_change (
    id bigserial PRIMARY KEY,
    at timestamptz NOT NULL DEFAULT now(),
    repo text NOT NULL,
    actor text NOT NULL,
    action text NOT NULL,
    detail jsonb NOT NULL
  )`;
}

/** One-time import: fills the catalog from seed data only while it is empty. Returns true if it imported. */
export async function importSeedIfEmpty(sql: Sql, seed: SeedData): Promise<boolean> {
  const [counted] = (await sql`SELECT count(*)::int AS n FROM catalog_repo`) as { n: number }[];
  if ((counted?.n ?? 0) > 0) return false;
  await sql.begin(async (tx) => {
    for (const [index, repo] of seed.repos.entries()) {
      await tx`INSERT INTO catalog_repo (repo, position, pillar, team, url)
        VALUES (${repo.repo}, ${index}, ${repo.pillar ?? null}, ${repo.team ?? null}, ${repo.url ?? null})`;
      for (const [position, e] of repo.events.entries()) {
        await tx`INSERT INTO catalog_event
          (repo, position, name, legacy, status, ai_category, ai_action, ai_event, ai_event_exclude)
          VALUES (${repo.repo}, ${position}, ${e.name}, ${JSON.stringify(e.legacy)}::jsonb, ${e.status},
            ${e.aiCategory ?? null}, ${e.aiAction ?? null}, ${e.aiEvent ?? null},
            ${e.aiEventExclude ? JSON.stringify(e.aiEventExclude) : null}::jsonb)`;
      }
      for (const [position, s] of (repo.stakeholders ?? []).entries()) {
        await tx`INSERT INTO catalog_stakeholder (repo, position, name, email, role, approved)
          VALUES (${repo.repo}, ${position}, ${s.name}, ${s.email}, ${s.role}, ${s.approved})`;
      }
    }
    await tx`INSERT INTO catalog_change (repo, actor, action, detail)
      VALUES ('*', 'system', 'import', ${JSON.stringify({ repos: seed.repos.length })}::jsonb)`;
  });
  return true;
}

type RepoRow = { repo: string; pillar: string | null; team: string | null; url: string | null };
type EventRow = {
  repo: string;
  name: string;
  legacy: string[] | string;
  status: SeedEvent["status"];
  ai_category: string | null;
  ai_action: string | null;
  ai_event: string | null;
  ai_event_exclude: string[] | string | null;
  disabled: boolean;
};
type StakeholderRow = {
  id: number | string;
  repo: string;
  name: string | null;
  email: string | null;
  role: StakeholderRole;
  approved: boolean;
};

function json<T>(value: T | string): T {
  return typeof value === "string" ? (JSON.parse(value) as T) : value;
}

export async function loadSeedFromPg(sql: Sql): Promise<SeedData> {
  const repos = (await sql`SELECT repo, pillar, team, url FROM catalog_repo ORDER BY position`) as RepoRow[];
  const events = (await sql`SELECT repo, name, legacy, status, ai_category, ai_action, ai_event, ai_event_exclude, disabled
    FROM catalog_event ORDER BY repo, position`) as EventRow[];
  const people = (await sql`SELECT id, repo, name, email, role, approved
    FROM catalog_stakeholder ORDER BY repo, position, id`) as StakeholderRow[];

  const eventsByRepo = new Map<string, SeedEvent[]>();
  for (const e of events) {
    const list = eventsByRepo.get(e.repo) ?? [];
    list.push({
      name: e.name,
      legacy: json<string[]>(e.legacy),
      status: e.status,
      disabled: e.disabled,
      ...(e.ai_category ? { aiCategory: e.ai_category } : {}),
      ...(e.ai_action ? { aiAction: e.ai_action } : {}),
      ...(e.ai_event ? { aiEvent: e.ai_event } : {}),
      ...(e.ai_event_exclude ? { aiEventExclude: json<string[]>(e.ai_event_exclude) } : {}),
    });
    eventsByRepo.set(e.repo, list);
  }
  const peopleByRepo = new Map<string, RepoStakeholder[]>();
  for (const s of people) {
    const list = peopleByRepo.get(s.repo) ?? [];
    list.push({ id: Number(s.id), name: s.name, email: s.email, role: s.role, approved: s.approved });
    peopleByRepo.set(s.repo, list);
  }
  return {
    repos: repos.map(
      (r): SeedRepo => ({
        repo: r.repo,
        ...(r.pillar ? { pillar: r.pillar } : {}),
        team: r.team,
        ...(peopleByRepo.has(r.repo) ? { stakeholders: peopleByRepo.get(r.repo)! } : {}),
        ...(r.url ? { url: r.url } : {}),
        events: eventsByRepo.get(r.repo) ?? [],
      }),
    ),
  };
}

export type StakeholderPatch = {
  name?: string | null;
  email?: string | null;
  role?: StakeholderRole;
  approved?: boolean;
};

/** Parses an untrusted request body into a patch, or returns an error message. */
export function parseStakeholderPatch(body: unknown): StakeholderPatch | string {
  if (!body || typeof body !== "object") return "body must be an object";
  const b = body as Record<string, unknown>;
  const patch: StakeholderPatch = {};
  for (const key of ["name", "email"] as const) {
    if (key in b) {
      const v = b[key];
      if (v !== null && typeof v !== "string") return `${key} must be a string or null`;
      patch[key] = typeof v === "string" && v.trim() ? v.trim() : null;
    }
  }
  if ("role" in b) {
    if (!STAKEHOLDER_ROLES.includes(b.role as StakeholderRole)) return "role must be primary, developer or product";
    patch.role = b.role as StakeholderRole;
  }
  if ("approved" in b) {
    if (typeof b.approved !== "boolean") return "approved must be a boolean";
    patch.approved = b.approved;
  }
  return patch;
}

async function logChange(tx: Sql, repo: string, actor: string, action: string, detail: unknown) {
  await tx`INSERT INTO catalog_change (repo, actor, action, detail)
    VALUES (${repo}, ${actor}, ${action}, ${JSON.stringify(detail)}::jsonb)`;
}

export async function updateStakeholder(
  sql: Sql,
  repo: string,
  id: number,
  patch: StakeholderPatch,
  actor: string,
): Promise<RepoStakeholder | null> {
  return sql.begin(async (tx) => {
    const [current] = (await tx`SELECT id, repo, name, email, role, approved FROM catalog_stakeholder
      WHERE id = ${id} AND repo = ${repo} FOR UPDATE`) as StakeholderRow[];
    if (!current) return null;
    const next = {
      name: "name" in patch ? (patch.name ?? null) : current.name,
      email: "email" in patch ? (patch.email ?? null) : current.email,
      role: patch.role ?? current.role,
      approved: patch.approved ?? current.approved,
    };
    await tx`UPDATE catalog_stakeholder SET name = ${next.name}, email = ${next.email},
      role = ${next.role}, approved = ${next.approved}, updated_at = now() WHERE id = ${id}`;
    await logChange(tx, repo, actor, "update_stakeholder", {
      id,
      before: { name: current.name, email: current.email, role: current.role, approved: current.approved },
      after: next,
    });
    return { id, ...next };
  });
}

export async function addStakeholder(
  sql: Sql,
  repo: string,
  input: StakeholderPatch & { role: StakeholderRole },
  actor: string,
): Promise<RepoStakeholder | null> {
  return sql.begin(async (tx) => {
    const [found] = (await tx`SELECT repo FROM catalog_repo WHERE repo = ${repo}`) as { repo: string }[];
    if (!found) return null;
    const [slot] = (await tx`SELECT COALESCE(MAX(position), -1) + 1 AS next
      FROM catalog_stakeholder WHERE repo = ${repo}`) as { next: number }[];
    const next = slot?.next ?? 0;
    const person = {
      name: input.name ?? null,
      email: input.email ?? null,
      role: input.role,
      approved: input.approved ?? false,
    };
    const [row] = (await tx`INSERT INTO catalog_stakeholder (repo, position, name, email, role, approved)
      VALUES (${repo}, ${next}, ${person.name}, ${person.email}, ${person.role}, ${person.approved})
      RETURNING id`) as { id: number | string }[];
    await logChange(tx, repo, actor, "add_stakeholder", { id: Number(row!.id), ...person });
    return { id: Number(row!.id), ...person };
  });
}

export async function removeStakeholder(sql: Sql, repo: string, id: number, actor: string): Promise<boolean> {
  return sql.begin(async (tx) => {
    const [gone] = (await tx`DELETE FROM catalog_stakeholder WHERE id = ${id} AND repo = ${repo}
      RETURNING name, email, role, approved`) as Omit<StakeholderRow, "id" | "repo">[];
    if (!gone) return false;
    await logChange(tx, repo, actor, "remove_stakeholder", { id, ...gone });
    return true;
  });
}

/** Disables or re-enables one event of a repo. Returns false when the repo has no such event. */
export async function setEventDisabled(
  sql: Sql,
  repo: string,
  eventName: string,
  disabled: boolean,
  actor: string,
): Promise<boolean> {
  return sql.begin(async (tx) => {
    const rows = (await tx`UPDATE catalog_event SET disabled = ${disabled}
      WHERE repo = ${repo} AND name = ${eventName} AND disabled <> ${disabled}
      RETURNING position`) as { position: number }[];
    if (rows.length === 0) {
      // Already in the requested state counts as success; an unknown event does not.
      const [exists] = (await tx`SELECT 1 AS one FROM catalog_event WHERE repo = ${repo} AND name = ${eventName} LIMIT 1`) as {
        one: number;
      }[];
      return Boolean(exists);
    }
    await logChange(tx, repo, actor, disabled ? "disable_event" : "enable_event", { event: eventName });
    return true;
  });
}
