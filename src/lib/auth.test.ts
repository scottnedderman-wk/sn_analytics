import { beforeAll, expect, test } from "bun:test";
import { exportJWK, generateKeyPair, SignJWT, type JWK } from "jose";
import { authConfigFromEnv, createAuthenticator, CSRF_HEADER, guardRoutes, requestUser, userFromClaims } from "./auth";

const ISS = "https://iam.test";
let priv: CryptoKey;
let jwk: JWK;

beforeAll(async () => {
  const pair = await generateKeyPair("RS256");
  priv = pair.privateKey;
  jwk = { ...(await exportJWK(pair.publicKey)), kid: "k1", alg: "RS256", use: "sig" };
});

function token(claims: Record<string, unknown>, issuer = ISS): Promise<string> {
  return new SignJWT(claims)
    .setProtectedHeader({ alg: "RS256", kid: "k1" })
    .setIssuer(issuer)
    .setExpirationTime("1h")
    .sign(priv);
}

const identityCalls: Array<{ url: string; cookie: string | null }> = [];

const fakeIam = (async (url: string | URL | Request, init?: RequestInit) => {
  const u = String(url);
  if (u.includes("/s/identity/v1/users/")) {
    identityCalls.push({ url: u, cookie: new Headers(init?.headers).get("cookie") });
    return u.endsWith("u_known")
      ? Response.json({
          data: {
            attributes: {
              username: "pat",
              email: "pat@workiva.com",
              displayName: "Pat Lee",
              profileImageUrl: "https://img/pat.png",
            },
          },
        })
      : u.endsWith("u_customer")
        ? Response.json({ data: { attributes: { email: "x@example.com" } } })
        : new Response("no", { status: 404 });
  }
  if (u.endsWith("openid-configuration")) return Response.json({ issuer: ISS, jwks_uri: "http://iam/keys" });
  if (u.endsWith("/keys")) return Response.json({ keys: [jwk] });
  return new Response("no", { status: 404 });
}) as unknown as typeof fetch;

const env = {
  NODE_ENV: "production",
  IAM_HOST: "https://wk-dev.wdesk.org",
  WORKIVA_IAM_DISCOVERY: "http://iam/.well-known/openid-configuration",
  BUN_PUBLIC_BASE_PATH: "/s/sn-analytics",
};

function setup(extra: Record<string, string> = {}) {
  const config = authConfigFromEnv({ ...env, ...extra });
  return { config, auth: createAuthenticator(config, { fetchImpl: fakeIam }) };
}

function req(path: string, init: { headers?: Record<string, string>; method?: string; token?: string } = {}): Request {
  const headers: Record<string, string> = {
    "x-forwarded-host": "h.wk-dev.wdesk.org",
    "x-forwarded-proto": "https",
    ...init.headers,
  };
  if (init.token) headers.cookie = `access_token=${init.token}`;
  return new Request(`http://localhost:3000${path}`, { method: init.method ?? "GET", headers });
}

test("a browser without a session is sent to IAM and back to the app on the IAM host", async () => {
  const { auth } = setup();
  const res = await auth.gate(req("/app/x?y=1", { headers: { accept: "text/html,*/*" } }));
  expect(res?.status).toBe(302);
  const to = new URL(res!.headers.get("location")!);
  expect(to.origin + to.pathname).toBe("https://wk-dev.wdesk.org/login/");
  expect(to.searchParams.get("next_url")).toBe("https://wk-dev.wdesk.org/s/sn-analytics/app/x?y=1");
});

test("API calls without a session get 401, not a redirect", async () => {
  const { auth } = setup();
  const res = await auth.gate(req("/api/catalog", { headers: { accept: "*/*" } }));
  expect(res?.status).toBe(401);
});

test("the return address ignores forwarded host headers", async () => {
  const { auth } = setup();
  const res = await auth.gate(req("/app/x", { headers: { accept: "text/html", "x-forwarded-host": "evil.example.com" } }));
  expect(res?.status).toBe(302);
  const next = new URL(res!.headers.get("location")!).searchParams.get("next_url");
  expect(next).toBe("https://wk-dev.wdesk.org/s/sn-analytics/app/x");
});

test("a valid Workiva token passes and the user is recorded", async () => {
  const { auth } = setup();
  const t = await token({ context: { user: "u1", username: "pat@workiva.com" } });
  const r = req("/api/catalog", { token: t });
  expect(await auth.gate(r)).toBeNull();
  expect(requestUser(r)?.username).toBe("pat@workiva.com");
});

test("tokens that are forged, wrong-issuer or expired are rejected", async () => {
  const { auth } = setup();
  const other = await generateKeyPair("RS256");
  const forged = await new SignJWT({ context: { user: "u", username: "a@workiva.com" } })
    .setProtectedHeader({ alg: "RS256", kid: "k1" })
    .setIssuer(ISS)
    .setExpirationTime("1h")
    .sign(other.privateKey);
  const wrongIssuer = await token({ context: { user: "u", username: "a@workiva.com" } }, "https://evil");
  const expired = await new SignJWT({ context: { user: "u", username: "a@workiva.com" } })
    .setProtectedHeader({ alg: "RS256", kid: "k1" })
    .setIssuer(ISS)
    .setExpirationTime(Math.floor(Date.now() / 1000) - 60)
    .sign(priv);
  for (const t of [forged, wrongIssuer, expired, "garbage"]) {
    expect((await auth.gate(req("/api/catalog", { token: t })))?.status).toBe(401);
  }
});

test("a token with only a user id is named through identity-services, once", async () => {
  const { auth } = setup({ IDENTITY_API_URL: "http://identity/s/identity/v1/users" });
  identityCalls.length = 0;
  const t = await token({ context: { user: "u_known" } });
  const first = req("/api/catalog", { token: t });
  expect(await auth.gate(first)).toBeNull();
  expect(requestUser(first)?.username).toBe("pat@workiva.com");
  expect(requestUser(first)?.displayName).toBe("Pat Lee");
  expect(requestUser(first)?.avatarUrl).toBe("https://img/pat.png");
  expect(await auth.gate(req("/api/catalog", { token: t }))).toBeNull();
  expect(identityCalls).toHaveLength(1);
  expect(identityCalls[0]).toEqual({ url: "http://identity/s/identity/v1/users/u_known", cookie: `access_token=${t}` });
});

test("a user id that resolves to another domain, or fails to resolve, is refused", async () => {
  const { auth } = setup({ IDENTITY_API_URL: "http://identity/s/identity/v1/users" });
  const customer = await token({ context: { user: "u_customer" } });
  const unknown = await token({ context: { user: "u_nobody" } });
  expect((await auth.gate(req("/api/catalog", { token: customer })))?.status).toBe(403);
  expect((await auth.gate(req("/api/catalog", { token: unknown })))?.status).toBe(403);
});

test("users outside the allowed email domains are refused", async () => {
  const { auth } = setup();
  const t = await token({ context: { user: "u2", username: "customer@example.com" } });
  expect((await auth.gate(req("/api/catalog", { token: t })))?.status).toBe(403);
  const { auth: noLookup } = setup({ IDENTITY_API_URL: "" });
  const noName = await token({ context: { user: "u3" } });
  expect((await noLookup.gate(req("/api/catalog", { token: noName })))?.status).toBe(403);
});

test("writes need the CSRF token and, when set, a writer allowlist", async () => {
  const { auth } = setup({ SN_ANALYTICS_WRITERS: "pat@workiva.com" });
  const pat = await token({ context: { user: "u1", username: "pat@workiva.com", csrf_token: "csrf-1" } });
  const sam = await token({ context: { user: "u4", username: "sam@workiva.com", csrf_token: "csrf-2" } });
  const post = (t: string, csrf?: string) =>
    req("/api/catalog/r/stakeholders", { method: "POST", token: t, headers: csrf ? { [CSRF_HEADER]: csrf } : {} });

  expect((await auth.gate(post(pat)))?.status).toBe(403); // no header
  expect((await auth.gate(post(pat, "wrong")))?.status).toBe(403);
  expect(await auth.gate(post(pat, "csrf-1"))).toBeNull();
  expect((await auth.gate(post(sam, "csrf-2")))?.status).toBe(403); // not a writer
  expect(await auth.gate(req("/api/catalog", { token: sam }))).toBeNull(); // may still read
});

test("without a csrf claim the token is derived from the session cookie", async () => {
  const { auth } = setup();
  const t = await token({ context: { user: "u1", username: "pat@workiva.com" } });
  const user = (await auth.user(req("/", { token: t })))!;
  const derived = auth.csrfFor(req("/", { token: t }), user);
  expect(derived).toMatch(/^[0-9a-f]{64}$/);
  const res = await auth.gate(req("/api/x", { method: "PATCH", token: t, headers: { [CSRF_HEADER]: derived } }));
  expect(res).toBeNull();
});

test("missing IAM configuration fails closed", async () => {
  const config = authConfigFromEnv({ NODE_ENV: "production" });
  const auth = createAuthenticator(config, { fetchImpl: fakeIam });
  const t = await token({ context: { user: "u1", username: "pat@workiva.com" } });
  expect((await auth.gate(req("/api/catalog", { token: t })))?.status).toBe(401);
  expect((await auth.gate(req("/", { headers: { accept: "text/html" } })))?.status).toBe(503);
});

test("dev auth works locally and is ignored in a deployed environment", async () => {
  const dev = authConfigFromEnv({ SN_ANALYTICS_DEV_AUTH: "true" });
  expect(dev.devUser).toBe("local.dev@workiva.com");
  expect(await createAuthenticator(dev).gate(req("/api/catalog"))).toBeNull();
  expect(authConfigFromEnv({ SN_ANALYTICS_DEV_AUTH: "true", NODE_ENV: "production" }).devUser).toBeNull();
  expect(authConfigFromEnv({ SN_ANALYTICS_DEV_AUTH: "true", WORKIVA_CLUSTER_NAME: "wk-dev" }).devUser).toBeNull();
});

test("guardRoutes protects every handler except the platform probes", async () => {
  const { auth } = setup();
  const routes = guardRoutes(
    {
      "/*": () => new Response("page"),
      "/_wk/ready": () => new Response("ok"),
      "/api/a": { GET: () => Response.json({ a: 1 }), POST: () => Response.json({ ok: true }) },
    },
    auth,
  );
  expect(await (routes["/_wk/ready"] as () => Response)().text()).toBe("ok");
  expect((await (routes["/*"] as unknown as (r: Request) => Promise<Response>)(req("/", { headers: { accept: "text/html" } }))).status).toBe(302);
  const api = routes["/api/a"] as unknown as { GET: (r: Request) => Promise<Response>; POST: (r: Request) => Promise<Response> };
  expect((await api.GET(req("/api/a"))).status).toBe(401);
  expect((await api.POST(req("/api/a", { method: "POST" }))).status).toBe(401);
  const t = await token({ context: { user: "u1", username: "pat@workiva.com" } });
  expect((await api.GET(req("/api/a", { token: t }))).status).toBe(200);
});

test("claims are read from both token shapes", () => {
  expect(userFromClaims({ context: { user: "u", email: "a@workiva.com", csrf_token: "c" } })).toEqual({
    userId: "u",
    username: "a@workiva.com",
    csrfToken: "c",
  });
  expect(userFromClaims({ urid: "u2", email: "b@workiva.com" })).toEqual({
    userId: "u2",
    username: "b@workiva.com",
    csrfToken: "",
  });
});

test("sign-out goes through IAM and returns to the app; dev auth has none", () => {
  const { auth } = setup();
  const url = new URL(auth.logoutUrl()!);
  expect(url.origin + url.pathname).toBe("https://wk-dev.wdesk.org/s/iam-service/session/logout");
  expect(url.searchParams.get("next_url")).toBe("https://wk-dev.wdesk.org/s/sn-analytics/");
  expect(createAuthenticator(authConfigFromEnv({ SN_ANALYTICS_DEV_AUTH: "true" })).logoutUrl()).toBeNull();
});
