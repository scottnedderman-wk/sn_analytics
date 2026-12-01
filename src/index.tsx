import { serve } from "bun";
import { catalogRoutes } from "@/api/catalog";
import { compareRoutes } from "@/api/compare";
import { contributorsRoutes } from "@/api/contributors";
import { eventCacheRoutes } from "@/api/eventCache";
import { eventAnalysisRoutes } from "@/api/eventAnalysis";
import { eventSampleRoutes } from "@/api/eventSample";
import { eventVolumeRoutes } from "@/api/eventVolume";
import { healthRoutes } from "@/api/health";
import { helloRoutes } from "@/api/hello";
import { homepageRoutes } from "@/api/homepage";
import { ensureCatalogSchema, importSeedIfEmpty, loadSeedFromPg } from "@/lib/catalogDb";
import { setCatalogLoader } from "@/lib/catalogSource";
import { seedJsonUrl } from "@/lib/dataPath";
import { openAppDatabase, sqlitePathFromEnv } from "@/lib/db";
import { bucketConfigFromEnv, restoreIfMissing, s3Store, startDbSync } from "@/lib/dbSync";
import { resumeHomepageRefresh } from "@/lib/homepageJob";
import { openPg, pgConfigFromEnv } from "@/lib/pg";
import type { SeedData } from "@/lib/seed";
import { listenPort, SERVE_IDLE_TIMEOUT_SECONDS } from "@/lib/port";
import { distHandler, useDist } from "@/lib/staticDist";

// Production serves the prebuilt, base-path-aware bundle from dist/; dev bundles index.html on the fly.
const index = useDist() ? distHandler() : (await import("./index.html")).default;

const sqlitePath = sqlitePathFromEnv();
const bucketConfig = bucketConfigFromEnv();
const store = bucketConfig ? s3Store(bucketConfig) : null;
if (store && bucketConfig) {
  try {
    if (await restoreIfMissing(sqlitePath, store, bucketConfig.key)) {
      console.log(`Restored ${sqlitePath} from bucket ${bucketConfig.bucket}`);
    }
  } catch (err) {
    console.error("[dbSync] restore failed, starting with an empty database:", err);
  }
}

const db = openAppDatabase(sqlitePath);
const dbSync =
  store && bucketConfig ? startDbSync({ db, sqlitePath, store, key: bucketConfig.key }) : null;
if (dbSync) {
  process.on("SIGTERM", () => {
    void dbSync.syncNow().finally(() => process.exit(0));
  });
}

// The catalog (repos, events, stakeholders, approvals) lives in Postgres when the platform provides it.
// Without it the app serves the bundled seed.json read-only. The first start imports seed.json.
let catalogSql: Bun.SQL | null = null;
const pgConfig = pgConfigFromEnv();
if (pgConfig) {
  try {
    const pg = openPg(pgConfig);
    await ensureCatalogSchema(pg);
    if (await importSeedIfEmpty(pg, (await Bun.file(seedJsonUrl).json()) as SeedData)) {
      console.log("[catalog] Imported seed.json into Postgres");
    }
    setCatalogLoader(() => loadSeedFromPg(pg));
    catalogSql = pg;
  } catch (err) {
    console.error("[catalog] Postgres unavailable, serving seed.json read-only:", err);
  }
}

resumeHomepageRefresh({ db });

const server = serve({
  port: listenPort(),
  idleTimeout: SERVE_IDLE_TIMEOUT_SECONDS,
  routes: {
    // Serve index.html for all unmatched routes.
    "/*": index,

    ...healthRoutes(),
    ...helloRoutes(),
    ...catalogRoutes({ sql: catalogSql }),
    ...compareRoutes(db),
    ...contributorsRoutes(db),
    ...eventVolumeRoutes(db),
    ...eventSampleRoutes(db),
    ...eventAnalysisRoutes(db),
    ...eventCacheRoutes(db),
    ...homepageRoutes({ db }),
  },

  development: process.env.NODE_ENV !== "production" && {
    // Enable browser hot reloading in development
    hmr: true,

    // Echo console logs from the browser to the server
    console: true,
  },
});

console.log(`🚀 Server running at ${server.url}`);
