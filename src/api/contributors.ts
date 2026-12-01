import type { Db } from "@/lib/db";
import { listRepoContributors } from "@/lib/repoContributors";

function decodeRouteParam(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export async function contributorsGetResponse(db: Db, repo: string) {
  return { contributors: await listRepoContributors(db, repo) };
}

export function contributorsRoutes(db: Db) {
  return {
    "/api/repos/:repo/contributors": {
      async GET(req: { params: { repo: string } }) {
        return Response.json(await contributorsGetResponse(db, decodeRouteParam(req.params.repo)));
      },
    },
  };
}
