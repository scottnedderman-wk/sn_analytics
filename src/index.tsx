import { serve } from "bun";
import { compareRoutes } from "@/api/compare";
import { contributorsRoutes } from "@/api/contributors";
import { debugDiscoveryRoutes } from "@/api/debugDiscovery";
import { eventCacheRoutes } from "@/api/eventCache";
import { eventAnalysisRoutes } from "@/api/eventAnalysis";
import { eventSampleRoutes } from "@/api/eventSample";
import { eventVolumeRoutes } from "@/api/eventVolume";
import { healthRoutes } from "@/api/health";
import { helloRoutes } from "@/api/hello";
import { homepageRoutes } from "@/api/homepage";
import { seedJsonUrl } from "@/lib/dataPath";
import { openAppDatabase, sqlitePathFromEnv } from "@/lib/db";
import { bucketConfigFromEnv, restoreIfMissing, s3Store, startDbSync } from "@/lib/dbSync";
import { resumeHomepageRefresh } from "@/lib/homepageJob";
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
resumeHomepageRefresh({ db });

const server = serve({
  port: listenPort(),
  idleTimeout: SERVE_IDLE_TIMEOUT_SECONDS,
  routes: {
    "/seed.json": () =>
      new Response(Bun.file(seedJsonUrl), {
        headers: { "Content-Type": "application/json; charset=utf-8" },
      }),

    // Serve index.html for all unmatched routes.
    "/*": index,

    ...healthRoutes(),
    ...debugDiscoveryRoutes(), // TEMPORARY: remove after reading the OIDC discovery document
    ...helloRoutes(),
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
