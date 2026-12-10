import { useEffect, useMemo, useState, type MouseEvent } from "react";
import { createStakeholder, deleteStakeholder, updateStakeholder, type StakeholderInput } from "./catalogApi";
import { ApprovalBadge, Stakeholders } from "./Stakeholders";
import {
  appHref,
  approvalStatus,
  dashboardSummary,
  fmt,
  githubRepoUrl,
  primaryStakeholder,
  pctColor,
  repoCompletion,
  REPO_SORT_LABELS,
  sortRepoResults,
  visibleRepos,
  type DashboardData,
  type ApprovalStatus,
  type RepoRecord,
  type RepoSort,
  type RepoStakeholder,
  type SortBy,
  type StatusFilter,
} from "@/lib/model";
import { useMe } from "@/app/useMe";
import { useVolumeWindow } from "@/app/VolumeWindowContext";
import { matchesStakeholder, ME_FILTER, meLabel } from "@/lib/stakeholderFilter";
import {
  Highlight,
  InternalLink,
  MagnifyIcon,
  Meter,
  UnassessableNote,
} from "@/components/ui";

type ApprovalFilter = "all" | ApprovalStatus["state"];
const EVENT_SORT: SortBy = "volume";

function LegendToggleIcon({ open }: { open: boolean }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden="true"
      className={open ? "rotate-180" : undefined}
    >
      <path d="M6 9l6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function RepoCard({
  repo: r,
  query,
  open,
  onToggle,
  onTip,
  onToggleApproval,
  editable,
  onSaveStakeholder,
  onRemoveStakeholder,
}: {
  repo: RepoRecord;
  query: string;
  open: boolean;
  onToggle: (open: boolean) => void;
  onTip: (text: string | null, e?: MouseEvent) => void;
  onToggleApproval: (index: number) => void;
  editable: boolean;
  onSaveStakeholder: (index: number | null, input: StakeholderInput) => Promise<string | null>;
  onRemoveStakeholder: (index: number) => Promise<string | null>;
}) {
  const { live, scored, pct, unassessable } = repoCompletion(r);
  const url = githubRepoUrl(r.repo);
  const primary = primaryStakeholder(r);
  const approval = approvalStatus(r.stakeholders);

  return (
    <details
      className="surf border rounded-lg"
      open={open}
      onToggle={(e) => onToggle((e.currentTarget as HTMLDetailsElement).open)}
    >
      <summary className="repo-summary flex items-center gap-3 px-4 py-3 hover:bg-black/[.02] rounded-lg">
        <span className="chev txt-3 shrink-0" aria-hidden="true">
          ▸
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2 flex-wrap">
            <span className="font-semibold text-[13.5px]">
              <Highlight text={r.repo} query={query} />
            </span>
            <a
              href={url}
              target="_blank"
              rel="noopener"
              onClick={(e) => e.stopPropagation()}
              className="text-[11.5px] underline decoration-dotted hover:opacity-70 shrink-0"
              style={{ color: "var(--text-secondary)" }}
              aria-label={`Open ${r.repo} on GitHub`}
            >
              GitHub ↗
            </a>
          </span>
          <span className="block mt-1.5 max-w-md">
            <Meter counts={r.counts} total={r.total} onTip={onTip} />
          </span>
        </span>
        <span
          className="shrink-0 hidden sm:block w-36 text-[12px] text-left truncate txt-2"
          title={primary?.name ? `${primary.name} (primary)` : undefined}
        >
          {primary?.name || <span className="txt-3">—</span>}
        </span>
        <span className="shrink-0 w-28 text-right">
          {unassessable ? (
            <span className="txt-3 text-[11.5px]">no mapping source</span>
          ) : pct === null ? (
            <span className="txt-3 text-[11.5px]">no live/not-seen</span>
          ) : (
            <>
              <span
                className="block text-[15px] font-bold tabular-nums"
                style={{ color: pctColor(pct) }}
              >
                {pct}%
              </span>
              <span className="block txt-3 text-[11px]">
                {live}/{scored} live
              </span>
            </>
          )}
        </span>
        <span className="shrink-0 hidden sm:flex items-start gap-4 text-right w-36">
          <span className="w-16">
            <span className="block text-[12.5px] tabular-nums font-medium">
              {r.volume30 ? fmt(r.volume30) : "—"}
            </span>
            <span className="block txt-3 text-[10.5px]">Amp</span>
          </span>
          <span className="w-16">
            <span className="block text-[12.5px] tabular-nums font-medium">
              {r.volume30Ai ? fmt(r.volume30Ai) : "—"}
            </span>
            <span className="block txt-3 text-[10.5px]">AI</span>
          </span>
        </span>
        <ApprovalBadge status={approval} />
        <span
          className="shrink-0 inline-flex"
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <InternalLink
            href={appHref(r.repo)}
            ariaLabel={`View ${r.repo} details`}
            className="hover:opacity-70 p-1.5 -mr-1.5 inline-flex items-center"
          >
            <MagnifyIcon size={24} />
          </InternalLink>
        </span>
      </summary>
      <div className="px-4 pb-4 pt-1">
        <Stakeholders
          stakeholders={r.stakeholders}
          editable={editable}
          onToggle={onToggleApproval}
          onSave={onSaveStakeholder}
          onRemove={onRemoveStakeholder}
        />
        {unassessable ? <UnassessableNote /> : null}
      </div>
    </details>
  );
}

export function Dashboard({
  data,
  onTip,
}: {
  data: DashboardData;
  onTip: (text: string | null, e?: MouseEvent) => void;
}) {
  const { error } = useVolumeWindow();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [approvalFilter, setApprovalFilter] = useState<ApprovalFilter>("all");
  const [stakeholder, setStakeholder] = useState("all");
  const me = useMe();
  const [stakeholderEdits, setStakeholderEdits] = useState<Record<string, RepoStakeholder[]>>({});
  const [openRepos, setOpenRepos] = useState<Set<string>>(new Set());
  const [legendOpen, setLegendOpen] = useState(false);
  const [repoSort, setRepoSort] = useState<RepoSort>("name");

  // Stakeholder changes made in this session (saved server-side), keyed by repo, layered over the loaded data.
  const repos = useMemo(
    () => data.repos.map((r) => (stakeholderEdits[r.repo] ? { ...r, stakeholders: stakeholderEdits[r.repo] } : r)),
    [data, stakeholderEdits],
  );
  // Rows carry database ids only when the catalog is backed by Postgres; otherwise it is read-only.
  const editable = useMemo(
    () => data.repos.some((r) => r.stakeholders?.some((s) => s.id !== undefined)),
    [data],
  );
  const stakeholderNames = useMemo(
    () =>
      [
        ...new Set(
          repos.flatMap((r) =>
            (r.stakeholders ?? []).map((s) => s.name).filter((n): n is string => Boolean(n)),
          ),
        ),
      ].sort((a, b) => a.localeCompare(b)),
    [repos],
  );
  const shown = useMemo(() => {
    const matching = repos.filter(
      (r) =>
        matchesStakeholder(r.stakeholders, stakeholder, me) &&
        (approvalFilter === "all" || approvalStatus(r.stakeholders).state === approvalFilter),
    );
    return sortRepoResults(visibleRepos(matching, query, filter, EVENT_SORT), repoSort);
  }, [repos, query, filter, stakeholder, me, approvalFilter, repoSort]);
  const summary = useMemo(() => dashboardSummary(data.repos), [data]);
  const q = query.trim();
  const eventCount = shown.reduce((s, r) => s + r.events.length, 0);
  const filtered = Boolean(q) || filter !== "all";

  useEffect(() => {
    if (q || filter !== "all") {
      setOpenRepos(new Set(shown.map((s) => s.repo.repo)));
    }
  }, [q, filter, shown]);

  function setStakeholders(repo: string, list: RepoStakeholder[]) {
    setStakeholderEdits((prev) => ({ ...prev, [repo]: list }));
  }

  function toggleApproval(repo: RepoRecord, index: number) {
    const list = repo.stakeholders ?? [];
    const person = list[index];
    if (!person) return;
    const next = !person.approved;
    setStakeholders(repo.repo, list.map((s, i) => (i === index ? { ...s, approved: next } : s)));
    // Persist when the catalog comes from the database (rows have ids); otherwise it stays session-only.
    if (person.id === undefined) return;
    updateStakeholder(repo.repo, person.id, { approved: next }).catch(() => setStakeholders(repo.repo, list));
  }

  async function saveStakeholder(repo: RepoRecord, index: number | null, input: StakeholderInput) {
    const list = repo.stakeholders ?? [];
    try {
      if (index === null) {
        setStakeholders(repo.repo, [...list, await createStakeholder(repo.repo, input)]);
      } else {
        const id = list[index]?.id;
        if (id === undefined) return "This catalog is read-only";
        const saved = await updateStakeholder(repo.repo, id, input);
        setStakeholders(repo.repo, list.map((s, i) => (i === index ? saved : s)));
      }
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : String(err);
    }
  }

  async function removeStakeholder(repo: RepoRecord, index: number) {
    const list = repo.stakeholders ?? [];
    const id = list[index]?.id;
    if (id === undefined) return "This catalog is read-only";
    try {
      await deleteStakeholder(repo.repo, id);
      setStakeholders(repo.repo, list.filter((_, i) => i !== index));
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : String(err);
    }
  }

  function setOpen(repo: string, next: boolean) {
    setOpenRepos((prev) => {
      const copy = new Set(prev);
      if (next) copy.add(repo);
      else copy.delete(repo);
      return copy;
    });
  }

  return (
    <>
      {error ? (
        <p className="text-[11px] mb-4" style={{ color: "var(--st-critical-ink)" }}>
          {error}
        </p>
      ) : null}

      <section
        aria-label="Summary"
        className="grid grid-cols-4 gap-3 mb-4"
      >
        <div className="surf border rounded-lg px-4 py-3.5">
          <div className="txt-2 text-[11.5px] font-medium">Applications</div>
          <div className="text-[26px] font-bold leading-tight mt-0.5 tabular-nums">
            {summary.applications}
          </div>
          <div className="txt-3 text-[11px] mt-0.5">
            {summary.tracked} tracked, {summary.unassessable} unassessable
          </div>
        </div>
        <div className="surf border rounded-lg px-4 py-3.5">
          <div className="txt-2 text-[11.5px] font-medium">Mapped events</div>
          <div className="text-[26px] font-bold leading-tight mt-0.5 tabular-nums">
            {summary.mapped.toLocaleString()}
          </div>
          <div className="txt-3 text-[11px] mt-0.5">
            legacy → Amplitude pairs
          </div>
        </div>
        <div className="surf border rounded-lg px-4 py-3.5">
          <div className="txt-2 text-[11.5px] font-medium">
            Live in Amplitude
          </div>
          <div
            className="text-[26px] font-bold leading-tight mt-0.5 tabular-nums"
            style={{ color: pctColor(summary.pct) }}
          >
            {summary.pct}%
          </div>
          <div className="txt-3 text-[11px] mt-0.5">
            {summary.live.toLocaleString()} of {summary.scored.toLocaleString()}{" "}
            live vs not seen
          </div>
        </div>
        <div className="surf border rounded-lg px-4 py-3.5">
          <div className="txt-2 text-[11.5px] font-medium">Not yet flowing</div>
          <div
            className="text-[26px] font-bold leading-tight mt-0.5 tabular-nums"
            style={{ color: "var(--st-critical-ink)" }}
          >
            {summary.missing.toLocaleString()}
          </div>
          <div className="txt-3 text-[11px] mt-0.5">
            Excluding blocked &amp; dev
          </div>
        </div>
      </section>

      <section className="flex flex-wrap items-center justify-between gap-y-2 gap-x-3 mb-5 w-full">
        <input
          type="search"
          placeholder="Filter events or apps…"
          aria-label="Filter events or applications"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="surf border rounded-md px-3 py-1.5 text-[12.5px] w-52 shrink-0 outline-none focus:ring-2 focus:ring-blue-500/40"
        />
        <label className="flex items-center gap-1.5 text-[12px] txt-2">
          <span className="whitespace-nowrap">Approve status</span>
          <select
            aria-label="Filter by approval status"
            value={approvalFilter}
            onChange={(e) => setApprovalFilter(e.target.value as ApprovalFilter)}
            className="surf border rounded-md px-2 py-1.5 text-[12px] font-medium outline-none focus:ring-2 focus:ring-blue-500/40"
          >
            <option value="all">All</option>
            <option value="none">Not approved</option>
            <option value="partial">Partially approved</option>
            <option value="full">Fully approved</option>
          </select>
        </label>
        <label className="flex items-center gap-1.5 text-[12px] txt-2">
          <span className="whitespace-nowrap">Event status</span>
          <select
            aria-label="Filter by event status"
            value={filter}
            onChange={(e) => setFilter(e.target.value as StatusFilter)}
            className="surf border rounded-md px-2 py-1.5 text-[12px] font-medium outline-none focus:ring-2 focus:ring-blue-500/40"
          >
            <option value="all">All</option>
            <option value="live">Live</option>
            <option value="stale">Stale</option>
            <option value="dev_only">Dev</option>
            <option value="blocked">Blocked</option>
            <option value="missing">Not seen</option>
          </select>
        </label>
        <label className="flex items-center gap-1.5 text-[12px] txt-2">
          <span className="whitespace-nowrap">Stakeholder</span>
          <select
            aria-label="Filter by stakeholder"
            value={stakeholder}
            onChange={(e) => setStakeholder(e.target.value)}
            className="surf border rounded-md px-2 py-1.5 text-[12px] font-medium outline-none focus:ring-2 focus:ring-blue-500/40 max-w-44"
          >
            <option value="all">All</option>
            {me ? <option value={ME_FILTER}>{meLabel(me)}</option> : null}
            {stakeholderNames.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </label>
      </section>

      <div className="flex items-center justify-between gap-3 mb-3">
        <p className="txt-3 text-[11.5px]" role="status" aria-live="polite">
          {shown.length} application{shown.length === 1 ? "" : "s"}
          {filtered
            ? ` · ${eventCount} matching event${eventCount === 1 ? "" : "s"}`
            : ""}
        </p>
        <div className="flex items-center gap-1.5">
          <label className="flex items-center gap-1.5 text-[12px] txt-2 mr-1.5">
            <span className="whitespace-nowrap">Sort</span>
            <select
              aria-label="Sort applications"
              value={repoSort}
              onChange={(e) => setRepoSort(e.target.value as RepoSort)}
              className="surf border rounded-md px-2 py-1.5 text-[12px] font-medium outline-none focus:ring-2 focus:ring-blue-500/40"
            >
              {(Object.keys(REPO_SORT_LABELS) as RepoSort[]).map((key) => (
                <option key={key} value={key}>
                  {REPO_SORT_LABELS[key]}
                </option>
              ))}
            </select>
          </label>
          <div className="flex gap-1.5">
            <button
              type="button"
              className="surf border rounded-md px-2.5 py-1.5 text-[12px] font-medium"
              onClick={() => setOpenRepos(new Set(shown.map((s) => s.repo.repo)))}
            >
              Expand all
            </button>
            <button
              type="button"
              className="surf border rounded-md px-2.5 py-1.5 text-[12px] font-medium"
              onClick={() => setOpenRepos(new Set())}
            >
              Collapse all
            </button>
          </div>
          <button
            type="button"
            className="surf border rounded-md p-1.5 txt-2 hover:opacity-80"
            aria-expanded={legendOpen}
            aria-controls="status-legend"
            aria-label={legendOpen ? "Hide status legend" : "Show status legend"}
            onClick={() => setLegendOpen((open) => !open)}
          >
            <LegendToggleIcon open={legendOpen} />
          </button>
        </div>
      </div>
      <section
        id="status-legend"
        className="surf border rounded-lg px-4 py-3 mb-3"
        hidden={!legendOpen}
      >
        <h2 className="text-[10.5px] font-bold uppercase tracking-wider txt-3 mb-2">
          Status legend
        </h2>
        <div className="flex flex-wrap gap-x-5 gap-y-2 text-[12px]">
          <span className="flex items-center gap-1.5">
            <b style={{ color: "var(--st-good-ink)" }}>✓</b>
            <span
              className="w-2.5 h-2.5 rounded-sm shrink-0"
              style={{ background: "var(--st-good)" }}
            />
            <b>Live</b>{" "}
            <span className="txt-3">
              — receiving events in Production (last 30d)
            </span>
          </span>
          <span className="flex items-center gap-1.5">
            <b style={{ color: "var(--st-warning-ink)" }}>△</b>
            <span
              className="w-2.5 h-2.5 rounded-sm shrink-0"
              style={{ background: "var(--st-warning)" }}
            />
            <b>Stale</b>{" "}
            <span className="txt-3">— seen in past year, silent last 30d</span>
          </span>
          <span className="flex items-center gap-1.5">
            <b style={{ color: "var(--st-warning-ink)" }}>⚙</b>
            <span
              className="w-2.5 h-2.5 rounded-sm shrink-0"
              style={{ background: "var(--st-warning)" }}
            />
            <b>Dev only</b>{" "}
            <span className="txt-3">— lower environments only</span>
          </span>
          <span className="flex items-center gap-1.5">
            <b style={{ color: "var(--st-serious-ink)" }}>⊘</b>
            <span
              className="w-2.5 h-2.5 rounded-sm shrink-0"
              style={{ background: "var(--st-serious)" }}
            />
            <b>Blocked</b>{" "}
            <span className="txt-3">— deleted or blocked in Amplitude</span>
          </span>
          <span className="flex items-center gap-1.5">
            <b style={{ color: "var(--st-critical-ink)" }}>✗</b>
            <span
              className="w-2.5 h-2.5 rounded-sm shrink-0"
              style={{ background: "var(--st-critical)" }}
            />
            <b>Not seen</b>{" "}
            <span className="txt-3">— mapped but never received</span>
          </span>
        </div>
        <h2 className="text-[10.5px] font-bold uppercase tracking-wider txt-3 mt-3.5 mb-2">
          Progress bar
        </h2>
        <div className="flex flex-wrap gap-x-5 gap-y-2 text-[12px]">
          <span className="flex items-center gap-1.5">
            <span
              className="w-2.5 h-2.5 rounded-sm shrink-0"
              style={{ background: "var(--st-good)" }}
            />{" "}
            Live
          </span>
          <span className="flex items-center gap-1.5">
            <span
              className="w-2.5 h-2.5 rounded-sm shrink-0"
              style={{ background: "var(--st-info)" }}
            />{" "}
            Blocked or dev-only
          </span>
          <span className="flex items-center gap-1.5">
            <span
              className="w-2.5 h-2.5 rounded-sm shrink-0"
              style={{ background: "var(--st-warning)" }}
            />{" "}
            Stale
          </span>
          <span className="flex items-center gap-1.5">
            <span
              className="w-2.5 h-2.5 rounded-sm shrink-0"
              style={{ background: "var(--st-critical)" }}
            />{" "}
            Not seen
          </span>
          <span className="txt-3">Hover any segment for counts.</span>
        </div>
      </section>
      {shown.length === 0 ? (
        <p className="txt-2 text-center py-12">
          No applications or events match that filter.
        </p>
      ) : (
        <main className="flex flex-col gap-2.5">
          {shown.map(({ repo }) => (
            <RepoCard
              key={repo.repo}
              repo={repo}
              query={q}
              open={openRepos.has(repo.repo)}
              onToggle={(next) => setOpen(repo.repo, next)}
              onTip={onTip}
              onToggleApproval={(index) => toggleApproval(repo, index)}
              editable={editable}
              onSaveStakeholder={(index, input) => saveStakeholder(repo, index, input)}
              onRemoveStakeholder={(index) => removeStakeholder(repo, index)}
            />
          ))}
        </main>
      )}

      <footer
        className="mt-10 pt-5 border-t txt-3 text-[11.5px]"
        style={{ borderColor: "var(--border)" }}
      >
        <p className="mb-1">
          <b>How status is determined.</b> An event counts as <b>Live</b> when
          the migrated (Amplitude) event name appears with non-zero volume in
          the Production project in the last 30 days. Completion % (per app and
          headline) is <b>live / (live + not seen)</b>; blocked, stale, and
          dev-only events are excluded from that ratio. Volume comes from
          Amplitude Production, last {data.volumeWindowDays ?? 30} days
          {data.volumeAsOf ? (
            <>
              {" "}
              ending <code>{data.volumeAsOf}</code>
            </>
          ) : (
            <>
              {" "}
              (<code>2026-08-11</code> export)
            </>
          )}
          ; the mapping comes from the migration spreadsheet (Browser Burn List,
          Revised Browser Burn List, Mapping, and Script Results tabs) and from
          each repo's <code>ANALYTICS_MIGRATION_MAPPING.md</code> where present.
        </p>
        <p>
          <b>Known gaps.</b> Repos <code>app_intelligence_dart</code>,{" "}
          <code>wdesk_sdk_extensibility</code> appear in the inventory with no
          next-gen mapping rows (and no in-repo mapping doc), so they cannot be
          assessed. Matching is by exact event-name string, so a name that
          differs between spreadsheet and Amplitude reads as “Not seen” even if
          related traffic is flowing under another name. Combined next-gen names
          in the tracker (joined with <code>/</code>) are split into separate
          rows.
        </p>
      </footer>
    </>
  );
}
