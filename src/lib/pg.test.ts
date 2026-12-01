import { expect, test } from "bun:test";
import { pgConfigFromEnv } from "./pg";

const env = {
  SNDB_DB_ENDPOINT_ADDRESS: "h.example.com",
  SNDB_DB_ENDPOINT_PORT: "5432",
  SNDB_DB_NAMES: "main",
  SNDB_DB_ADMIN_USERNAME: "postgres",
  SNDB_DB_ADMIN_PASSWORD: "secret",
  PATH: "/bin",
};

test("pgConfigFromEnv derives the connection from the platform's <NAME>_DB_* vars", () => {
  expect(pgConfigFromEnv(env)).toMatchObject({ host: "h.example.com", port: 5432, database: "main", user: "postgres", tls: true });
  expect(pgConfigFromEnv({ PATH: "/bin" })).toBeNull();
  expect(pgConfigFromEnv({ ...env, SNDB_DB_ADMIN_PASSWORD: undefined })).toBeNull();
});

test("TLS is off only for a local database", () => {
  expect(pgConfigFromEnv({ ...env, SNDB_DB_ENDPOINT_ADDRESS: "localhost" })?.tls).toBe(false);
});
