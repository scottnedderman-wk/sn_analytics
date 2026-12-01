import { expect, test } from "bun:test";
import { discoveryResponse } from "./debugDiscovery";

test("returns the discovery document from the configured URL", async () => {
  let requested = "";
  const out = await discoveryResponse("http://iam.local/.well-known/openid-configuration", async (url) => {
    requested = url;
    return new Response(JSON.stringify({ issuer: "https://iam", jwks_uri: "https://iam/jwks" }));
  });
  expect(requested).toBe("http://iam.local/.well-known/openid-configuration");
  expect(out.status).toBe(200);
  expect(out.body).toMatchObject({ upstreamStatus: 200, document: { issuer: "https://iam" } });
});

test("reports a missing env var without fetching", async () => {
  let called = false;
  const out = await discoveryResponse(undefined, async () => {
    called = true;
    return new Response("");
  });
  expect(called).toBe(false);
  expect(out.status).toBe(500);
});

test("reports fetch failures as 502 and truncates non-JSON bodies", async () => {
  const failed = await discoveryResponse("http://x", async () => {
    throw new Error("connect refused");
  });
  expect(failed.status).toBe(502);
  expect(failed.body).toMatchObject({ error: "connect refused" });

  const html = await discoveryResponse("http://x", async () => new Response("<html>" + "a".repeat(5000)));
  expect((html.body as { document: string }).document.length).toBe(2000);
});
