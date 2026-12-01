import type { DbStatus } from "@/lib/dbStatus";

export function FallbackBanner({ status }: { status: DbStatus | null }) {
  if (!status || status.mode === "postgres") return null;
  const why =
    status.reason === "unavailable"
      ? "The database is unavailable."
      : "No database is configured.";
  return (
    <div
      role="alert"
      className="-mx-5 px-5 py-2 text-[12.5px] font-medium"
      style={{
        background: "color-mix(in srgb, var(--st-warning) 22%, var(--surface-1))",
        color: "var(--st-warning-ink)",
        borderBottom: "1px solid var(--st-warning)",
      }}
    >
      Stale data warning: {why} Showing the bundled catalog (read-only, edits and approvals are disabled) and a
      local cache that resets on restart.
    </div>
  );
}
