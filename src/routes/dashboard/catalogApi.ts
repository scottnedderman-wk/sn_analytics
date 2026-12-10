import { withBase } from "@/lib/basePath";
import { writeFetch } from "@/lib/csrf";
import type { RepoStakeholder, StakeholderRole } from "@/lib/model";

export type StakeholderInput = {
  name?: string | null;
  email?: string | null;
  role?: StakeholderRole;
  approved?: boolean;
};

const url = (repo: string, id?: number) =>
  withBase(`/api/catalog/${encodeURIComponent(repo)}/stakeholders${id === undefined ? "" : `/${id}`}`);

async function send(method: string, target: string, body?: StakeholderInput | { disabled: boolean }): Promise<Response> {
  const res = await writeFetch(target, {
    method,
    headers: { "Content-Type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!res.ok) {
    const message = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(message?.error ?? `Request failed (${res.status})`);
  }
  return res;
}

export async function setEventDisabled(repo: string, eventName: string, disabled: boolean): Promise<void> {
  await send(
    "PATCH",
    withBase(`/api/catalog/${encodeURIComponent(repo)}/events/${encodeURIComponent(eventName)}`),
    { disabled },
  );
}

export async function createStakeholder(repo: string, input: StakeholderInput): Promise<RepoStakeholder> {
  return (await (await send("POST", url(repo), input)).json()) as RepoStakeholder;
}

export async function updateStakeholder(repo: string, id: number, input: StakeholderInput): Promise<RepoStakeholder> {
  return (await (await send("PATCH", url(repo, id), input)).json()) as RepoStakeholder;
}

export async function deleteStakeholder(repo: string, id: number): Promise<void> {
  await send("DELETE", url(repo, id));
}
