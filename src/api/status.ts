import { getDbStatus } from "@/lib/dbStatus";

export function statusRoutes() {
  return {
    "/api/status": {
      GET() {
        return Response.json(getDbStatus());
      },
    },
  };
}
