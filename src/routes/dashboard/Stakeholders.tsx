import { useState } from "react";
import { STAKEHOLDER_ROLES, type ApprovalStatus, type RepoStakeholder, type StakeholderRole } from "@/lib/model";
import type { StakeholderInput } from "./catalogApi";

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

const COLUMNS = "grid grid-cols-[6rem_minmax(0,1fr)_minmax(0,1.4fr)_5rem_4.5rem] gap-x-3";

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

function Icon({ children, size = 16 }: { children: React.ReactNode; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

const PlusIcon = () => (
  <Icon size={18}>
    <path d="M12 5v14M5 12h14" />
  </Icon>
);
const PencilIcon = () => (
  <Icon>
    <path d="M4 20h4L19 9l-4-4L4 16z" />
    <path d="M13.5 6.5l4 4" />
  </Icon>
);
const TrashIcon = () => (
  <Icon>
    <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
  </Icon>
);
const XIcon = () => (
  <Icon>
    <path d="M6 6l12 12M18 6L6 18" />
  </Icon>
);

function IconButton({
  label,
  onClick,
  disabled,
  danger,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="p-0.5 rounded hover:opacity-70 disabled:opacity-40"
      style={{ color: danger ? "var(--st-critical)" : "var(--text-muted)" }}
    >
      {children}
    </button>
  );
}

type Draft = { role: StakeholderRole; name: string; email: string };

const FIELD = "w-full min-w-0 rounded border px-1.5 py-0.5 text-[12px] bg-transparent";

function EditRow({
  initial,
  onSave,
  onCancel,
}: {
  initial: Draft;
  onSave: (input: StakeholderInput) => Promise<string | null>;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    setError(null);
    const message = await onSave({ role: draft.role, name: draft.name.trim() || null, email: draft.email.trim() || null });
    setBusy(false);
    if (message) setError(message);
  }

  return (
    <div className="border-t py-1" style={{ borderColor: "var(--grid)" }}>
      <div className={`${COLUMNS} items-center text-[12px]`}>
        <select
          aria-label="Role"
          className={FIELD}
          value={draft.role}
          onChange={(e) => setDraft({ ...draft, role: e.target.value as StakeholderRole })}
        >
          {STAKEHOLDER_ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABEL[r]}
            </option>
          ))}
        </select>
        <input
          aria-label="Name"
          className={FIELD}
          value={draft.name}
          placeholder="Name"
          onChange={(e) => setDraft({ ...draft, name: e.target.value })}
        />
        <input
          aria-label="Email"
          className={FIELD}
          type="email"
          value={draft.email}
          placeholder="Email"
          onChange={(e) => setDraft({ ...draft, email: e.target.value })}
        />
        <span />
        <span className="flex justify-end gap-1">
          <IconButton label="Save stakeholder" onClick={save} disabled={busy}>
            <CheckIcon on />
          </IconButton>
          <IconButton label="Cancel" onClick={onCancel} disabled={busy}>
            <XIcon />
          </IconButton>
        </span>
      </div>
      {error ? (
        <p role="alert" className="text-[11px] mt-1" style={{ color: "var(--st-critical)" }}>
          {error}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Stakeholder table. Approval toggles are always available; add/edit/remove appear when `editable`
 * (the catalog is backed by the database). Handlers resolve to an error message, or null on success.
 */
export function Stakeholders({
  stakeholders,
  editable = false,
  onToggle,
  onSave,
  onRemove,
}: {
  stakeholders?: RepoStakeholder[];
  editable?: boolean;
  onToggle: (index: number) => void;
  /** `index` is null when adding a new stakeholder. */
  onSave?: (index: number | null, input: StakeholderInput) => Promise<string | null>;
  onRemove?: (index: number) => Promise<string | null>;
}) {
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const [confirming, setConfirming] = useState<number | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const list = stakeholders ?? [];
  if (!list.length && !editable) return null;

  async function save(index: number | null, input: StakeholderInput) {
    const message = (await onSave?.(index, input)) ?? null;
    if (!message) setEditing(null);
    return message;
  }

  async function remove(index: number) {
    const message = (await onRemove?.(index)) ?? null;
    setRemoveError(message);
    setConfirming(null);
  }

  return (
    <section aria-label="Stakeholders" className="mb-4">
      <div className="flex items-center justify-between mb-2">
        <h3 className="text-[10.5px] font-bold uppercase tracking-wider txt-3">Stakeholders</h3>
        {editable ? (
          <IconButton label="Add stakeholder" onClick={() => setEditing("new")} disabled={editing === "new"}>
            <PlusIcon />
          </IconButton>
        ) : null}
      </div>
      <div className={`${COLUMNS} txt-3 text-[11px] font-semibold pb-1`}>
        <span>Role</span>
        <span>Name</span>
        <span>Email</span>
        <span className="text-center">Approved</span>
        <span />
      </div>
      {list.map((s, i) => {
        const who = s.name ?? ROLE_LABEL[s.role];
        if (editing === i) {
          return (
            <EditRow
              key={s.id ?? `${s.role}-${i}`}
              initial={{ role: s.role, name: s.name ?? "", email: s.email ?? "" }}
              onSave={(input) => save(i, input)}
              onCancel={() => setEditing(null)}
            />
          );
        }
        return (
          <div
            key={s.id ?? `${s.role}-${i}`}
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
            <span className="flex justify-end gap-1">
              {editable && confirming === i ? (
                <>
                  <IconButton label={`Confirm remove ${who}`} onClick={() => remove(i)} danger>
                    <CheckIcon on />
                  </IconButton>
                  <IconButton label="Cancel remove" onClick={() => setConfirming(null)}>
                    <XIcon />
                  </IconButton>
                </>
              ) : editable ? (
                <>
                  <IconButton label={`Edit ${who}`} onClick={() => setEditing(i)}>
                    <PencilIcon />
                  </IconButton>
                  <IconButton
                    label={`Remove ${who}`}
                    onClick={() => {
                      setRemoveError(null);
                      setConfirming(i);
                    }}
                    danger
                  >
                    <TrashIcon />
                  </IconButton>
                </>
              ) : null}
            </span>
          </div>
        );
      })}
      {editing === "new" ? (
        <EditRow
          initial={{ role: "developer", name: "", email: "" }}
          onSave={(input) => save(null, input)}
          onCancel={() => setEditing(null)}
        />
      ) : null}
      {removeError ? (
        <p role="alert" className="text-[11px] mt-1" style={{ color: "var(--st-critical)" }}>
          {removeError}
        </p>
      ) : null}
    </section>
  );
}
