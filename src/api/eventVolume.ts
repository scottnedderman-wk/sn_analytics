import type { Db } from "@/lib/db";
import { listEventVolumeDaily, listRepoVolumeDaily } from "@/lib/eventVolumeCache";
import { parseDayWindow, type DayWindow } from "@/lib/volumeWindow";

function decodeRouteParam(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export async function eventVolumeGetResponse(
  db: Db,
  repo: string,
  eventName: string,
  window: DayWindow,
) {
  return {
    rows: (await listEventVolumeDaily(db, repo, eventName, window)).map((row) => ({
      source: row.source,
      day: row.day,
      count: row.count,
    })),
  };
}

export async function repoVolumeGetResponse(db: Db, repo: string, window: DayWindow) {
  return {
    rows: (await listRepoVolumeDaily(db, repo, window)).map((row) => ({
      eventName: row.eventName,
      source: row.source,
      day: row.day,
      count: row.count,
    })),
  };
}

export function eventVolumeRoutes(db: Db) {
  return {
    "/api/repos/:repo/volume": {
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
        return Response.json(await repoVolumeGetResponse(db, decodeRouteParam(req.params.repo), window));
      },
    },
    "/api/repos/:repo/events/:eventName/volume": {
      async GET(req: Request & { params: { repo: string; eventName: string } }) {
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
        return Response.json(
          await eventVolumeGetResponse(db, decodeRouteParam(req.params.repo), decodeRouteParam(req.params.eventName), window),
        );
      },
    },
  };
}
