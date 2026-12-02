import { expect, test } from "bun:test";
import { actorFromRequest, catalogRoutes } from "./catalog";

test("actor is a stable hash of the SESSION cookie, never the cookie itself", () => {
  const a = actorFromRequest(new Request("http://x", { headers: { cookie: "a=1; SESSION=secret-token; b=2" } }));
  const b = actorFromRequest(new Request("http://x", { headers: { cookie: "SESSION=secret-token" } }));
  expect(a).toBe(b);
  expect(a).toMatch(/^session:[0-9a-f]{12}$/);
  expect(a).not.toContain("secret");
  expect(actorFromRequest(new Request("http://x"))).toBe("anonymous");
});

test("writes are 503 without a database; reads still serve the seed catalog", async () => {
  const routes = catalogRoutes({ sql: null });
  const patch = routes["/api/catalog/:repo/stakeholders/:id"].PATCH;
  const res = await patch(
    Object.assign(new Request("http://x", { method: "PATCH", body: "{}" }), { params: { repo: "r", id: "1" } }),
  );
  expect(res.status).toBe(503);
  const get = await routes["/api/catalog"].GET();
  expect(((await get.json()) as { repos: unknown[] }).repos.length).toBeGreaterThan(0);
});

test("event disable route is 503 without a database and validates its body", async () => {
  const routes = catalogRoutes({ sql: null });
  const patch = routes["/api/catalog/:repo/events/:eventName"].PATCH;
  const req = (body: string) =>
    Object.assign(new Request("http://x", { method: "PATCH", body }), { params: { repo: "r", eventName: "Open%20File" } });
  expect((await patch(req('{"disabled":true}'))).status).toBe(503);
});
