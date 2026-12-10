import { useEffect, useState } from "react";
import { withBase } from "@/lib/basePath";
import type { Me } from "./UserMenu";

let pending: Promise<Me | null> | null = null;

/** The signed-in user, fetched once per page load and shared by everything that needs it. */
function loadMe(): Promise<Me | null> {
  pending ??= fetch(withBase("/api/me"))
    .then((res) => (res.ok ? (res.json() as Promise<Me>) : null))
    .then((body) => (body?.username ? body : null))
    .catch(() => {
      pending = null;
      return null;
    });
  return pending;
}

export function useMe(): Me | null {
  const [me, setMe] = useState<Me | null>(null);
  useEffect(() => {
    let cancelled = false;
    void loadMe().then((value) => {
      if (!cancelled && value) setMe(value);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return me;
}
