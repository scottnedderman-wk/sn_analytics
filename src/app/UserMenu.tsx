import { useEffect, useRef, useState } from "react";
import { withBase } from "@/lib/basePath";

export type Me = {
  username: string;
  displayName?: string;
  avatarUrl?: string;
  logoutUrl?: string | null;
};

/** Up to two letters from a name or email's local part. */
export function initialsFor(me: Pick<Me, "username" | "displayName">): string {
  const source = (me.displayName || me.username.split("@")[0] || "?").replace(/[._-]+/g, " ").trim();
  const words = source.split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? words[0]![0]! + words[words.length - 1]![0]! : source.slice(0, 2);
  return letters.toUpperCase();
}

export function Avatar({ me, size = 28 }: { me: Me; size?: number }) {
  const [broken, setBroken] = useState(false);
  const common = { width: size, height: size, borderRadius: "9999px" } as const;
  if (me.avatarUrl && !broken) {
    return (
      <img
        src={me.avatarUrl}
        alt=""
        referrerPolicy="no-referrer"
        onError={() => setBroken(true)}
        style={{ ...common, objectFit: "cover" }}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className="inline-flex items-center justify-center text-[11px] font-semibold text-white bg-blue-600"
      style={common}
    >
      {initialsFor(me)}
    </span>
  );
}

/** Signed-in user at the top right, with a drop-down holding Sign out. Renders nothing until /api/me answers. */
export function UserMenu({ me: given }: { me?: Me | null }) {
  const [fetched, setFetched] = useState<Me | null>(null);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const me = given ?? fetched;

  useEffect(() => {
    if (given !== undefined) return;
    let cancelled = false;
    fetch(withBase("/api/me"))
      .then((res) => (res.ok ? (res.json() as Promise<Me>) : null))
      .then((body) => {
        if (!cancelled && body?.username) setFetched(body);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [given]);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  if (!me) return null;
  const name = me.displayName || me.username;
  return (
    <div ref={root} className="relative">
      <button
        type="button"
        aria-label="Account menu"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-2 rounded-md px-1.5 py-1 text-[12px] font-medium hover:opacity-80"
      >
        <Avatar me={me} />
        <span className="hidden max-w-[16rem] truncate sm:inline">{name}</span>
        <span aria-hidden="true" className="txt-2 text-[10px]">
          ▾
        </span>
      </button>
      {open ? (
        <div
          role="menu"
          className="surf absolute right-0 z-40 mt-1 min-w-[14rem] rounded-md border p-1 text-[12px] shadow-lg"
          style={{ borderColor: "var(--border)" }}
        >
          <div className="px-2.5 py-2">
            <div className="font-semibold">{name}</div>
            {me.displayName ? <div className="txt-2 truncate">{me.username}</div> : null}
          </div>
          {me.logoutUrl ? (
            <a
              role="menuitem"
              href={me.logoutUrl}
              className="block rounded px-2.5 py-1.5 hover:opacity-70"
              style={{ borderTop: "1px solid var(--border)" }}
            >
              Sign out
            </a>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
