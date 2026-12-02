export type EventStatus = "live" | "stale" | "dev_only" | "blocked" | "missing";
export type StatusFilter = "all" | EventStatus;
export type SortBy = "name" | "volume";

export type MigrationEvent = {
  name: string;
  legacy: string[];
  status: EventStatus;
  v30: number;
  v365: number;
  dev30: number;
  merged: boolean;
  pr: string | null;
  amp_count: number | null;
  ss_error: string;
  queried: number;
  series30?: number[];
  aiCategory?: string;
  aiAction?: string;
  aiEvent?: string;
  aiEventExclude?: string[];
  ai30?: number | null;
  aiSeries30?: number[];
  /**
   * Set by the database-backed catalog (true = excluded from KPIs and volume totals). Absent for the
   * read-only file catalog, which is how the UI knows not to offer the toggle.
   */
  disabled?: boolean;
};

export type StakeholderRole = "primary" | "developer" | "product";

export type RepoStakeholder = {
  /** Database row id; absent for file-backed (read-only) catalogs. */
  id?: number;
  name: string | null;
  email: string | null;
  role: StakeholderRole;
  approved: boolean;
};

export const STAKEHOLDER_ROLES: StakeholderRole[] = ["primary", "developer", "product"];

export type ApprovalStatus = {
  state: "none" | "partial" | "full";
  approved: number;
  total: number;
};

/**
 * Derived from the stakeholders: "full" needs at least one approved stakeholder in each role;
 * "none" means nobody is approved; anything else is "partial".
 */
export function approvalStatus(stakeholders: RepoStakeholder[] | undefined): ApprovalStatus {
  const list = stakeholders ?? [];
  const approved = list.filter((s) => s.approved).length;
  const everyRoleApproved = STAKEHOLDER_ROLES.every((role) =>
    list.some((s) => s.role === role && s.approved),
  );
  const state = approved === 0 ? "none" : everyRoleApproved ? "full" : "partial";
  return { state, approved, total: list.length };
}

/** The stakeholder whose name appears on the app card. */
export function primaryStakeholder(repo: { stakeholders?: RepoStakeholder[] }): RepoStakeholder | undefined {
  return repo.stakeholders?.find((s) => s.role === "primary");
}

export type EventTally = {
  counts: Partial<Record<EventStatus, number>>;
  total: number;
  live: number;
  volume30: number;
  volume30Ai: number;
};

/** Status counts and volume totals for a repo. Disabled events are shown but never counted. */
export function tallyEvents(events: MigrationEvent[]): EventTally {
  const counts: Partial<Record<EventStatus, number>> = {};
  let volume30 = 0;
  let volume30Ai = 0;
  let total = 0;
  for (const e of events) {
    if (e.disabled) continue;
    total++;
    counts[e.status] = (counts[e.status] || 0) + 1;
    volume30 += e.v30 || 0;
    if (e.ai30 != null) volume30Ai += e.ai30;
  }
  return { counts, total, live: counts.live || 0, volume30, volume30Ai };
}

export type RepoRecord = {
  repo: string;
  pillar?: string;
  team?: string | null;
  stakeholders?: RepoStakeholder[];
  url?: string;
  events: MigrationEvent[];
  counts: Partial<Record<EventStatus, number>>;
  total: number;
  live: number;
  volume30: number;
  volume30Ai?: number;
  sources: string[];
  prs: unknown[];
  inv_mapped: number;
  inv_unmapped: number;
};

/** The repo with one event disabled or re-enabled and its KPI totals recomputed. */
export function withEventDisabled(repo: RepoRecord, eventName: string, disabled: boolean): RepoRecord {
  const events = repo.events.map((e) => (e.name === eventName ? { ...e, disabled } : e));
  return { ...repo, events, ...tallyEvents(events) };
}

export type DashboardData = {
  provenance: string;
  volumeAsOf?: string;
  volumeWindowDays?: number;
  volumeRefreshedAt?: string;
  repos: RepoRecord[];
};

export function formatUpdatedAgo(isoOrYmd: string, now = new Date()): string {
  const raw = isoOrYmd.length <= 10 ? `${isoOrYmd}T00:00:00.000Z` : isoOrYmd;
  const then = new Date(raw);
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const day = Date.UTC(then.getUTCFullYear(), then.getUTCMonth(), then.getUTCDate());
  const days = Math.round((today - day) / 86_400_000);
  if (days <= 0) return "Updated today";
  if (days === 1) return "Updated yesterday";
  return `Updated ${days} days ago`;
}

export type AppRoute = { page: "home" } | { page: "app"; repo: string } | { page: "unknown" };

export function fmt(n: number): string {
  if (n >= 1e6) return (n / 1e6).toFixed(1) + "M";
  if (n >= 1e3) return (n / 1e3).toFixed(0) + "K";
  return String(n);
}

export function pctColor(pct: number): string {
  if (pct === 100) return "var(--st-good-ink)";
  if (pct >= 70) return "var(--text-primary)";
  return "var(--st-critical-ink)";
}

export function isTemplateName(name: string, legacy: string[]): boolean {
  return /[<>${}]/.test(name) || /[<>${}]/.test(legacy.join(","));
}

export function sortEvents(evs: MigrationEvent[], sortBy: SortBy): MigrationEvent[] {
  const out = evs.slice();
  if (sortBy === "volume") {
    out.sort((a, b) => {
      const av = a.v30 || a.dev30 || 0;
      const bv = b.v30 || b.dev30 || 0;
      return bv - av || a.name.localeCompare(b.name);
    });
  } else {
    out.sort((a, b) => a.name.localeCompare(b.name));
  }
  return out;
}

export function topLiveByVolume(events: MigrationEvent[], limit = 5): MigrationEvent[] {
  return sortEvents(
    events.filter((e) => e.status === "live"),
    "volume",
  ).slice(0, limit);
}

export function sparklinePath(values: number[], width: number, height: number): string {
  if (values.length < 2) return "";
  const max = Math.max(...values, 0);
  const span = max || 1;
  return values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * width;
      const y = height - (v / span) * height;
      return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
}

export function eventMatches(ev: MigrationEvent, repo: string, query: string, filter: StatusFilter): boolean {
  if (filter !== "all" && ev.status !== filter) return false;
  if (!query) return true;
  return (
    ev.name.toLowerCase().includes(query) ||
    ev.legacy.some((l) => l.toLowerCase().includes(query)) ||
    repo.toLowerCase().includes(query)
  );
}

export function visibleRepos(
  repos: RepoRecord[],
  query: string,
  filter: StatusFilter,
  sortBy: SortBy,
): Array<{ repo: RepoRecord; events: MigrationEvent[] }> {
  const q = query.trim().toLowerCase();
  const out: Array<{ repo: RepoRecord; events: MigrationEvent[] }> = [];
  for (const r of repos) {
    const events = sortEvents(
      r.events.filter((e) => eventMatches(e, r.repo, q, filter)),
      sortBy,
    );
    const repoMatch = !q || r.repo.toLowerCase().includes(q);
    if (!events.length && !(repoMatch && r.total === 0 && filter === "all")) continue;
    out.push({ repo: r, events });
  }
  return out.sort((a, b) => a.repo.repo.localeCompare(b.repo.repo, undefined, { sensitivity: "base" }));
}

export type RepoSort = "name" | "amp" | "ai" | "live";

export const REPO_SORT_LABELS: Record<RepoSort, string> = {
  name: "Repo name",
  amp: "Amplitude volume",
  ai: "AppIntel volume",
  live: "Live event %",
};

/** Orders repos by name (A–Z) or, for the numeric sorts, highest first; repos without a value go last. */
export function sortRepoResults<T extends { repo: RepoRecord }>(items: T[], by: RepoSort): T[] {
  const byName = (a: T, b: T) =>
    a.repo.repo.localeCompare(b.repo.repo, undefined, { sensitivity: "base" });
  if (by === "name") return items.slice().sort(byName);
  const value = (r: RepoRecord): number | null => {
    if (by === "amp") return r.volume30;
    if (by === "ai") return r.volume30Ai ?? null;
    return repoCompletion(r).pct;
  };
  return items.slice().sort((a, b) => {
    const av = value(a.repo);
    const bv = value(b.repo);
    if (av === null && bv === null) return byName(a, b);
    if (av === null) return 1;
    if (bv === null) return -1;
    return bv - av || byName(a, b);
  });
}

/** No mapped events. A repo whose events are all disabled still has a mapping, so it is assessable. */
export function isUnassessable(r: RepoRecord): boolean {
  return r.total === 0 && !r.events.some((e) => e.disabled);
}

export function dashboardSummary(repos: RepoRecord[]) {
  const tracked = repos.length;
  const unassessable = repos.filter(isUnassessable).length;
  const applications = tracked - unassessable;
  const mapped = repos.reduce((s, r) => s + r.total, 0);
  const live = repos.reduce((s, r) => s + (r.counts.live || 0), 0);
  const missing = repos.reduce((s, r) => s + (r.counts.missing || 0), 0);
  const scored = live + missing;
  const pct = scored ? Math.round((live / scored) * 100) : 0;
  return { tracked, unassessable, applications, mapped, live, missing, scored, pct };
}

export function appHref(repo: string): string {
  return `/app/${encodeURIComponent(repo)}`;
}

export function parseRoute(pathname: string): AppRoute {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (path === "/") return { page: "home" };
  const match = path.match(/^\/app\/([^/]+)$/);
  if (match?.[1]) return { page: "app", repo: decodeURIComponent(match[1]) };
  return { page: "unknown" };
}

export function repoCompletion(r: RepoRecord): {
  live: number;
  missing: number;
  scored: number;
  pct: number | null;
  unassessable: boolean;
} {
  const live = r.counts.live || 0;
  const missing = r.counts.missing || 0;
  const scored = live + missing;
  return {
    live,
    missing,
    scored,
    pct: scored ? Math.round((live / scored) * 100) : null,
    unassessable: isUnassessable(r),
  };
}

export function githubRepoUrl(repo: string): string {
  return `https://github.com/Workiva/${repo}`;
}
