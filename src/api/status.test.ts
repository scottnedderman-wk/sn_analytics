import { expect, test } from "bun:test";
import { setDbStatus } from "@/lib/dbStatus";
import { statusRoutes } from "./status";

test("/api/status reports the database mode", async () => {
  const get = statusRoutes()["/api/status"].GET;
  setDbStatus({ mode: "postgres" });
  expect(await get().json()).toEqual({ mode: "postgres" });
  setDbStatus({ mode: "fallback", reason: "unavailable" });
  expect(await get().json()).toEqual({ mode: "fallback", reason: "unavailable" });
});
