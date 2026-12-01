import type { ApprovalStatus, RepoStakeholder, StakeholderRole } from "@/lib/model";

const ROLE_LABEL: Record<StakeholderRole, string> = {
  primary: "Primary",
  developer: "Developer",
  product: "Product",
};

function CheckIcon({ on }: { on: boolean }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={on ? 3 : 2}
      aria-hidden="true"
    >
      <path d="M5 12.5l4.5 4.5L19 7.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const COLUMNS = "grid grid-cols-[6rem_minmax(0,1fr)_minmax(0,1.4fr)_5rem] gap-x-3";

const STATUS_LABEL = { none: "Not approved", partial: "Partially approved", full: "Fully approved" } as const;
const STATUS_COLOR = {
  none: "var(--text-muted)",
  partial: "var(--st-warning)",
  full: "var(--st-good)",
} as const;

/** Derived approval state: dashed ring (none), half-filled ring (partial), filled check (full). */
export function ApprovalBadge({ status, size = 30 }: { status: ApprovalStatus; size?: number }) {
  const label = `${STATUS_LABEL[status.state]} (${status.approved} of ${status.total} stakeholders)`;
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      data-approval={status.state}
      className="shrink-0 inline-flex ml-4"
      style={{ color: STATUS_COLOR[status.state] }}
    >
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        {status.state === "none" ? (
          <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2" strokeDasharray="3 3" />
        ) : null}
        {status.state === "partial" ? (
          <>
            <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2" />
            <path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor" />
          </>
        ) : null}
        {status.state === "full" ? (
          <>
            <circle cx="12" cy="12" r="10" fill="currentColor" />
            <path
              d="M7 12.5l3.5 3.5L17 9"
              stroke="#fff"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </>
        ) : null}
      </svg>
    </span>
  );
}

/** Approval is session-only for now; the parent owns the state and does not persist it. */
export function Stakeholders({
  stakeholders,
  onToggle,
}: {
  stakeholders?: RepoStakeholder[];
  onToggle: (index: number) => void;
}) {
  if (!stakeholders?.length) return null;

  return (
    <section aria-label="Stakeholders" className="mb-4">
      <h3 className="text-[10.5px] font-bold uppercase tracking-wider txt-3 mb-2">Stakeholders</h3>
      <div className={`${COLUMNS} txt-3 text-[11px] font-semibold pb-1`}>
        <span>Role</span>
        <span>Name</span>
        <span>Email</span>
        <span className="text-center">Approved</span>
      </div>
      {stakeholders.map((s, i) => {
        const who = s.name ?? ROLE_LABEL[s.role];
        return (
          <div
            key={`${s.role}-${i}`}
            className={`${COLUMNS} items-center border-t py-1 text-[12px]`}
            style={{ borderColor: "var(--grid)" }}
          >
            <span className="txt-2">{ROLE_LABEL[s.role]}</span>
            <span className="truncate">{s.name ?? <span className="txt-3">—</span>}</span>
            <span className="truncate txt-2">{s.email ?? <span className="txt-3">—</span>}</span>
            <span className="flex justify-center">
              <button
                type="button"
                role="switch"
                aria-checked={s.approved}
                aria-label={`${s.approved ? "Unapprove" : "Approve"} ${who}`}
                onClick={() => onToggle(i)}
                className="p-0.5 rounded hover:opacity-70"
                style={{ color: s.approved ? "var(--st-good-ink)" : "var(--text-muted)" }}
              >
                <CheckIcon on={s.approved} />
              </button>
            </span>
          </div>
        );
      })}
    </section>
  );
}
