/** TEMPORARY: probes RDS connectivity from the deployed pod. Delete after verifying. Never returns secret values. */
type Env = Record<string, string | undefined>;

export function dbEnvNames(env: Env): string[] {
  return Object.keys(env)
    .filter((k) => /_DB_|_PROXY_ENDPOINT$/.test(k))
    .sort();
}

/** Finds the resource prefix (e.g. SNDB) from `<NAME>_DB_ENDPOINT_ADDRESS`. */
export function dbConfigFromEnv(env: Env) {
  const key = Object.keys(env).find((k) => k.endsWith("_DB_ENDPOINT_ADDRESS"));
  if (!key) return null;
  const p = key.slice(0, -"ENDPOINT_ADDRESS".length);
  const host = env[key];
  const port = env[`${p}ENDPOINT_PORT`] ?? "5432";
  const database = (env[`${p}NAMES`] ?? "").split(",")[0]?.trim() || "postgres";
  const user = env[`${p}ADMIN_USERNAME`] ?? "postgres";
  const password = env[`${p}ADMIN_PASSWORD`];
  if (!host || !password) return null;
  return { prefix: p, host, port: Number(port), database, user, password };
}

export function debugDbRoutes(env: Env = process.env) {
  return {
    "/api/debug/db": async () => {
      const names = dbEnvNames(env);
      const cfg = dbConfigFromEnv(env);
      if (!cfg) {
        return Response.json({ envNames: names, allEnvNames: Object.keys(env).sort(), error: "no DB env vars found" });
      }
      const started = Date.now();
      const sql = new Bun.SQL({
        hostname: cfg.host,
        port: cfg.port,
        database: cfg.database,
        username: cfg.user,
        password: cfg.password,
        tls: true,
        connectionTimeout: 10,
        max: 1,
      });
      try {
        const [row] = await sql`select version() as version, current_database() as db, current_user as usr`;
        return Response.json({ envNames: names, host: cfg.host, database: cfg.database, ok: true, ms: Date.now() - started, row });
      } catch (err) {
        return Response.json({ envNames: names, host: cfg.host, database: cfg.database, ok: false, ms: Date.now() - started, error: String(err) });
      } finally {
        await sql.close().catch(() => {});
      }
    },
  };
}
