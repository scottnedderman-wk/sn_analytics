import type { RepoStakeholder } from "./model";

/** Filter value for "the signed-in user". Real stakeholder names are never this. */
export const ME_FILTER = "__me__";

export type FilterMe = { username: string; displayName?: string };

/** A stakeholder row is the signed-in user when the emails match (names differ too often to trust). */
export function isMe(stakeholder: Pick<RepoStakeholder, "email">, me: FilterMe | null): boolean {
  const mine = me?.username.trim().toLowerCase();
  const theirs = stakeholder.email?.trim().toLowerCase();
  return Boolean(mine && theirs && mine === theirs);
}

export function matchesStakeholder(
  stakeholders: RepoStakeholder[] | undefined,
  value: string,
  me: FilterMe | null,
): boolean {
  if (value === "all") return true;
  if (value === ME_FILTER) return Boolean(stakeholders?.some((s) => isMe(s, me)));
  return Boolean(stakeholders?.some((s) => s.name === value));
}

export function meLabel(me: FilterMe): string {
  return `Me (${me.displayName || me.username})`;
}
