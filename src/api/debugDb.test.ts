import { expect, test } from "bun:test";
import { dbConfigFromEnv, dbEnvNames } from "./debugDb";

const env = {
  SNDB_DB_ENDPOINT_ADDRESS: "h.example.com",
  SNDB_DB_ENDPOINT_PORT: "5432",
  SNDB_DB_NAMES: "main",
  SNDB_DB_ADMIN_USERNAME: "postgres",
  SNDB_DB_ADMIN_PASSWORD: "secret",
  PATH: "/bin",
};

test("dbConfigFromEnv derives the resource prefix", () => {
  expect(dbConfigFromEnv(env)).toMatchObject({ host: "h.example.com", port: 5432, database: "main", user: "postgres" });
  expect(dbConfigFromEnv({ PATH: "/bin" })).toBeNull();
});

test("dbEnvNames lists names only", () => {
  expect(dbEnvNames(env)).toHaveLength(5);
  expect(dbEnvNames(env).join()).not.toContain("secret");
});
