/** Postgres (Aurora) connection, configured from the env vars the platform injects for the `sndb` resource. */
type Env = Record<string, string | undefined>;

export type PgConfig = {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
  tls: boolean;
};

/** Finds the resource prefix (e.g. `SNDB_DB_`) from `<NAME>_DB_ENDPOINT_ADDRESS`. */
export function pgConfigFromEnv(env: Env = process.env): PgConfig | null {
  const key = Object.keys(env).find((k) => k.endsWith("_DB_ENDPOINT_ADDRESS"));
  if (!key) return null;
  const p = key.slice(0, -"ENDPOINT_ADDRESS".length);
  const host = env[key];
  const password = env[`${p}ADMIN_PASSWORD`];
  if (!host || !password) return null;
  return {
    host,
    port: Number(env[`${p}ENDPOINT_PORT`] ?? "5432"),
    database: (env[`${p}NAMES`] ?? "").split(",")[0]?.trim() || "postgres",
    user: env[`${p}ADMIN_USERNAME`] ?? "postgres",
    password,
    // Local development databases don't speak TLS; the managed cluster always does.
    tls: !/^(localhost|127\.0\.0\.1)$/.test(host),
  };
}

export function openPg(config: PgConfig): Bun.SQL {
  return new Bun.SQL({
    hostname: config.host,
    port: config.port,
    database: config.database,
    username: config.user,
    password: config.password,
    tls: config.tls,
    connectionTimeout: 15,
    max: 5,
  });
}
