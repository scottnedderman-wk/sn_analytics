import type { Db } from "@/lib/db";
import { compareRowFromCache, type CompareRow } from "@/lib/eventCompare";
import { listCompareCache } from "@/lib/eventCompareCache";
import { refreshEventCompare, refreshRepoCompares, type RefreshDeps } from "@/lib/eventCompareRefresh";
import { credsFromEnv, type SnowflakeCreds } from "@/lib/snowflakeEvents";

export type CompareRouteDeps = RefreshDeps & {
  credsFromEnv?: () => SnowflakeCreds;
};

export function decodeRouteParam(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export async function compareGetResponse(db: Db, repo: string): Promise<{ rows: CompareRow[] }> {
  const rows = (await listCompareCache(db, repo)).map((c) =>
    compareRowFromCache(c.eventName, c.snapshot, c.refreshedAt, c.lastError),
  );
  return { rows };
}

export async function compareRefreshEvent(
  db: Db,
  repo: string,
  eventName: string,
  deps?: CompareRouteDeps,
): Promise<{ rows: CompareRow[] }> {
  const creds = (deps?.credsFromEnv ?? credsFromEnv)();
  const row = await refreshEventCompare(repo, eventName, db, creds, deps);
  return { rows: [row] };
}

export async function compareRefreshRepo(
  db: Db,
  repo: string,
  deps?: CompareRouteDeps,
): Promise<{ rows: CompareRow[] }> {
  const creds = (deps?.credsFromEnv ?? credsFromEnv)();
  const rows = await refreshRepoCompares(repo, db, creds, deps);
  return { rows };
}

function jsonError(err: unknown, status = 500): Response {
  const message = err instanceof Error ? err.message : String(err);
  return Response.json({ error: message }, { status });
}

export function compareRoutes(db: Db, deps?: CompareRouteDeps) {
  return {
    "/api/compare/:repo": {
      async GET(req: { params: { repo: string } }) {
        return Response.json(await compareGetResponse(db, decodeRouteParam(req.params.repo)));
      },
    },
    "/api/compare/:repo/refresh": {
      async POST(req: { params: { repo: string } }) {
        try {
          const repo = decodeRouteParam(req.params.repo);
          return Response.json(await compareRefreshRepo(db, repo, deps));
        } catch (err) {
          return jsonError(err);
        }
      },
    },
    "/api/compare/:repo/events/:eventName/refresh": {
      async POST(req: { params: { repo: string; eventName: string } }) {
        try {
          const repo = decodeRouteParam(req.params.repo);
          const eventName = decodeRouteParam(req.params.eventName);
          return Response.json(await compareRefreshEvent(db, repo, eventName, deps));
        } catch (err) {
          return jsonError(err);
        }
      },
    },
  };
}
