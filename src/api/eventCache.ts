import type { Db } from "@/lib/db";
import { cachedAnalysisEventNames } from "@/lib/eventAnalysisCache";
import { cachedExampleEventNames } from "@/lib/eventExampleCache";
import { parseDayWindow, type DayWindow } from "@/lib/volumeWindow";

function decodeRouteParam(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export async function cachedEventsResponse(db: Db, repo: string, window: DayWindow) {
  return {
    analyses: await cachedAnalysisEventNames(db, repo, window),
    examples: await cachedExampleEventNames(db, repo, window),
  };
}

export function eventCacheRoutes(db: Db) {
  return {
    "/api/repos/:repo/cached-events": {
      async GET(req: Request & { params: { repo: string } }) {
        const url = new URL(req.url);
        let window;
        try {
          window = parseDayWindow({
            start: url.searchParams.get("start"),
            end: url.searchParams.get("end"),
          });
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          return Response.json({ error: message }, { status: 400 });
        }
        return Response.json(await cachedEventsResponse(db, decodeRouteParam(req.params.repo), window));
      },
    },
  };
}
