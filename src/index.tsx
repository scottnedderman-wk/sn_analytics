import { serve } from "bun";
import { catalogRoutes } from "@/api/catalog";
import { compareRoutes } from "@/api/compare";
import { contributorsRoutes } from "@/api/contributors";
import { eventCacheRoutes } from "@/api/eventCache";
import { eventAnalysisRoutes } from "@/api/eventAnalysis";
import { eventSampleRoutes } from "@/api/eventSample";
import { eventVolumeRoutes } from "@/api/eventVolume";
import { healthRoutes } from "@/api/health";
import { meRoutes } from "@/api/me";
import { helloRoutes } from "@/api/hello";
import { homepageRoutes } from "@/api/homepage";
import { statusRoutes } from "@/api/status";
import { authConfigFromEnv, createAuthenticator, guardRoutes } from "@/lib/auth";
import { ensureCatalogSchema, importSeedIfEmpty, loadSeedFromPg } from "@/lib/catalogDb";
import { setCatalogLoader } from "@/lib/catalogSource";
import { seedJsonUrl } from "@/lib/dataPath";
import { ensureAppSchema, openAppDatabase, sqlitePathFromEnv, type Db } from "@/lib/db";
import { resumeHomepageRefresh } from "@/lib/homepageJob";
import { openPg, pgConfigFromEnv } from "@/lib/pg";
import type { SeedData } from "@/lib/seed";
import { listenPort, SERVE_IDLE_TIMEOUT_SECONDS } from "@/lib/port";
import { setDbStatus } from "@/lib/dbStatus";
import { distHandler, useDist } from "@/lib/staticDist";

const authConfig = authConfigFromEnv();
const auth = createAuthenticator(authConfig);

// Production serves the prebuilt, base-path-aware bundle from dist/; dev bundles index.html on the fly.
// The dev bundle cannot sit behind the auth gate, so it is only allowed with the local dev-auth bypass.
if (!useDist() && !authConfig.devUser) {
  throw new Error("Refusing to start: no production build in dist/ and SN_ANALYTICS_DEV_AUTH is not set");
}
const index = useDist() ? distHandler() : (await import("./index.html")).default;

// Postgres (the platform's RDS) holds the catalog and the volume cache. Without it the app serves the
// bundled seed.json read-only and keeps its cache in a local SQLite file.
let db: Db | null = null;
let catalogSql: Bun.SQL | null = null;
const pgConfig = pgConfigFromEnv();
if (pgConfig) {
  try {
    const pg = openPg(pgConfig);
    await ensureCatalogSchema(pg);
    await ensureAppSchema(pg);
    if (await importSeedIfEmpty(pg, (await Bun.file(seedJsonUrl).json()) as SeedData)) {
      console.log("[catalog] Imported seed.json into Postgres");
    }
    setCatalogLoader(() => loadSeedFromPg(pg));
    catalogSql = pg;
    db = pg;
    setDbStatus({ mode: "postgres" });
  } catch (err) {
    setDbStatus({ mode: "fallback", reason: "unavailable" });
    console.error("[db] Postgres unavailable, using seed.json read-only and a local SQLite cache:", err);
  }
}
if (!db) db = await openAppDatabase(sqlitePathFromEnv());

void resumeHomepageRefresh({ db });

const server = serve({
  port: listenPort(),
  idleTimeout: SERVE_IDLE_TIMEOUT_SECONDS,
  routes: guardRoutes(
    {
    // Serve index.html for all unmatched routes.
    "/*": index,

    ...healthRoutes(),
    ...statusRoutes(),
    ...helloRoutes(),
    ...catalogRoutes({ sql: catalogSql }),
    ...compareRoutes(db),
    ...contributorsRoutes(db),
    ...eventVolumeRoutes(db),
    ...eventSampleRoutes(db),
    ...eventAnalysisRoutes(db),
    ...eventCacheRoutes(db),
    ...homepageRoutes({ db }),
    ...meRoutes(auth, authConfig),
    },
    auth,
  ),

  development: process.env.NODE_ENV !== "production" && {
    // Enable browser hot reloading in development
    hmr: true,

    // Echo console logs from the browser to the server
    console: true,
  },
});

console.log(`🚀 Server running at ${server.url}`);
