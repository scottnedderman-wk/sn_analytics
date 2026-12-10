import { createHmac, timingSafeEqual } from "node:crypto";
import { createLocalJWKSet, jwtVerify, type JSONWebKeySet, type JWTPayload } from "jose";
import { normalizeBasePath } from "./basePath";

/**
 * Workiva IAM authentication for every route.
 *
 * The platform ingress does no auth, so the app does it: a browser without a valid `access_token`
 * cookie is sent to IAM to sign in; API calls get a 401. The token is a JWT checked against the
 * IAM issuer's published keys (WORKIVA_IAM_DISCOVERY). Anything not configured fails closed.
 */

export { CSRF_HEADER } from "./csrf";
import { CSRF_HEADER } from "./csrf";
const KEY_TTL_MS = 60 * 60 * 1000;
const KEY_RETRY_MS = 30 * 1000;

export type AuthUser = {
  userId: string;
  username: string;
  csrfToken: string;
  /** From the identity profile; absent when the token itself names the user. */
  displayName?: string;
  avatarUrl?: string;
};

type Profile = { name: string; displayName: string; avatarUrl: string };

export type AuthConfig = {
  iamHost: string;
  discoveryUrl: string;
  /** Expected token issuer; read from the discovery document when unset. */
  issuer: string;
  /** Email domains allowed in at all. */
  allowedDomains: string[];
  /** Emails (or user ids) allowed to change data. Empty: any allowed user. */
  writers: string[];
  /** In-cluster identity-services users URL, to name a token that carries only a user id. Empty disables. */
  identityUrl: string;
  /** Local development only: skip IAM and act as this user. */
  devUser: string | null;
  basePath: string;
};

function list(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

export function authConfigFromEnv(env: Record<string, string | undefined> = process.env): AuthConfig {
  const deployed = env.NODE_ENV === "production" || Boolean(env.WORKIVA_CLUSTER_NAME);
  const wantsDev = ["1", "true", "yes"].includes((env.SN_ANALYTICS_DEV_AUTH ?? "").toLowerCase());
  if (wantsDev && deployed) {
    console.error("[auth] SN_ANALYTICS_DEV_AUTH is ignored in a deployed environment");
  }
  const domains = list(env.SN_ANALYTICS_ALLOWED_DOMAINS);
  return {
    iamHost: (env.IAM_HOST ?? "").trim().replace(/\/+$/, ""),
    discoveryUrl: (env.WORKIVA_IAM_DISCOVERY ?? "").trim(),
    issuer: (env.WORKIVA_IAM_ISSUER ?? "").trim(),
    allowedDomains: domains.length ? domains : ["workiva.com"],
    writers: list(env.SN_ANALYTICS_WRITERS),
    identityUrl: (env.IDENTITY_API_URL ?? "http://identity-services.workiva:8080/s/identity/v1/users").trim().replace(/\/+$/, ""),
    devUser: wantsDev && !deployed ? (env.SN_ANALYTICS_DEV_USER ?? "local.dev@workiva.com") : null,
    basePath: normalizeBasePath(env.BUN_PUBLIC_BASE_PATH),
  };
}

function first(...values: unknown[]): string {
  for (const value of values) if (typeof value === "string" && value) return value;
  return "";
}

/** IAM nests identity under `context` on newer tokens and flat on older ones; read both. */
export function userFromClaims(claims: JWTPayload): AuthUser {
  const raw = (claims as Record<string, unknown>).context;
  const context = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const flat = claims as Record<string, unknown>;
  return {
    userId: first(context.user, flat.urid, flat.usr),
    username: first(
      context.username,
      context.preferred_username,
      context.email,
      flat.username,
      flat.preferred_username,
      flat.email,
    ),
    csrfToken: first(context.csrf_token, flat.csrf_token),
  };
}

export type AuthDeps = {
  fetchImpl?: typeof fetch;
  now?: () => number;
};

type Keys = { jwks: JSONWebKeySet; issuer: string; at: number };

export type Authenticator = {
  /** The signed-in user, or null. */
  user(req: Request): Promise<AuthUser | null>;
  /** A response when the request must not proceed, otherwise null. */
  gate(req: Request): Promise<Response | null>;
  /** The CSRF token the page must send back on writes. */
  csrfFor(req: Request, user: AuthUser): string;
  logoutUrl(): string | null;
};

const users = new WeakMap<Request, AuthUser>();

/** The user the gate admitted for this request (for the audit log). */
export function requestUser(req: Request): AuthUser | undefined {
  return users.get(req);
}

function cookie(req: Request, name: string): string {
  const header = req.headers.get("cookie") ?? "";
  for (const part of header.split(";")) {
    const at = part.indexOf("=");
    if (at > 0 && part.slice(0, at).trim() === name) return decodeURIComponent(part.slice(at + 1).trim());
  }
  return "";
}

function isNavigation(req: Request): boolean {
  if (req.method !== "GET" && req.method !== "HEAD") return false;
  if (req.headers.get("x-requested-with") === "XMLHttpRequest") return false;
  return (req.headers.get("accept") ?? "").includes("text/html");
}

function isWrite(req: Request): boolean {
  return req.method !== "GET" && req.method !== "HEAD" && req.method !== "OPTIONS";
}

function emailDomain(username: string): string {
  const at = username.lastIndexOf("@");
  return at < 0 ? "" : username.slice(at + 1).toLowerCase();
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function createAuthenticator(config: AuthConfig, deps: AuthDeps = {}): Authenticator {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const now = deps.now ?? Date.now;
  let keys: Keys | null = null;
  let failedAt = 0;
  let loggedShape = false;
  const profiles = new Map<string, { profile: Profile; at: number }>();

  /** Tokens often name the user only by id; identity-services returns the caller's own profile for the same cookie. */
  async function resolveProfile(userId: string, token: string): Promise<Profile | null> {
    if (!config.identityUrl || !userId) return null;
    const cached = profiles.get(userId);
    if (cached && now() - cached.at < KEY_TTL_MS) return cached.profile;
    try {
      const res = await fetchImpl(`${config.identityUrl}/${encodeURIComponent(userId)}`, {
        headers: { Cookie: `access_token=${token}`, Accept: "application/vnd.api+json" },
        signal: AbortSignal.timeout(5_000),
      });
      if (!res.ok) throw new Error(`identity ${res.status}`);
      const body = (await res.json()) as { data?: { attributes?: Record<string, unknown> } };
      const attributes = body.data?.attributes ?? {};
      // On wk-dev the profile's email is in "email" and it also has "displayName" (confirmed from the logs,
      // 2026-12-10). The other names are fallbacks for profiles shaped differently.
      const nameKeys = ["email", "emailAddress", "primaryEmail", "username", "userName", "login"];
      // No picture attribute has been seen under these names; the log line below lists what the profile has.
      const avatarKeys = ["profileImageUrl", "profilePictureURL", "profilePictureUrl"];
      const nameKey = nameKeys.find((k) => typeof attributes[k] === "string" && attributes[k]);
      const avatarKey = avatarKeys.find((k) => typeof attributes[k] === "string" && attributes[k]);
      if (!nameKey) {
        console.warn("[auth] identity profile has no usable name; attributes:", Object.keys(attributes).sort().join(","));
        return null;
      }
      const profile: Profile = {
        name: String(attributes[nameKey]),
        displayName: first(attributes.displayName),
        avatarUrl: avatarKey ? String(attributes[avatarKey]) : "",
      };
      profiles.set(userId, { profile, at: now() });
      // Attribute names only, never values: records which fields identity-services fills in.
      console.log(
        `[auth] named a signed-in user from identity attribute "${nameKey}"; avatar attribute: ${avatarKey ?? "none"}; displayName: ${profile.displayName ? "yes" : "no"}; attributes: ${Object.keys(attributes).sort().join(",")}`,
      );
      return profile;
    } catch (err) {
      console.warn("[auth] could not resolve the signed-in user's name:", err instanceof Error ? err.message : err);
      return null;
    }
  }

  async function loadKeys(force: boolean): Promise<Keys | null> {
    if (keys && !force && now() - keys.at < KEY_TTL_MS) return keys;
    if (now() - failedAt < KEY_RETRY_MS) return keys;
    if (!config.discoveryUrl) {
      console.error("[auth] WORKIVA_IAM_DISCOVERY is not set");
      return null;
    }
    try {
      const discovery = await fetchImpl(config.discoveryUrl, { signal: AbortSignal.timeout(10_000) });
      if (!discovery.ok) throw new Error(`discovery ${discovery.status}`);
      const doc = (await discovery.json()) as { jwks_uri?: string; issuer?: string };
      if (!doc.jwks_uri) throw new Error("discovery has no jwks_uri");
      const res = await fetchImpl(doc.jwks_uri, { signal: AbortSignal.timeout(10_000) });
      if (!res.ok) throw new Error(`jwks ${res.status}`);
      keys = { jwks: (await res.json()) as JSONWebKeySet, issuer: config.issuer || doc.issuer || "", at: now() };
      return keys;
    } catch (err) {
      failedAt = now();
      console.error("[auth] could not load Workiva IAM keys:", err instanceof Error ? err.message : err);
      return keys;
    }
  }

  async function verify(token: string, force: boolean): Promise<JWTPayload | null> {
    const loaded = await loadKeys(force);
    if (!loaded || !loaded.issuer) return null;
    try {
      const { payload } = await jwtVerify(token, createLocalJWKSet(loaded.jwks), { issuer: loaded.issuer });
      return payload;
    } catch {
      return null;
    }
  }

  async function user(req: Request): Promise<AuthUser | null> {
    if (config.devUser) return { userId: "local-dev", username: config.devUser, csrfToken: "local-dev" };
    const token = cookie(req, "access_token");
    if (!token) return null;
    // A failed check may just mean the signing keys rotated, so retry once with fresh keys.
    const claims = (await verify(token, false)) ?? (await verify(token, true));
    if (!claims) return null;
    let found = userFromClaims(claims);
    if (!found.userId && !found.username) return null;
    if (!found.username) {
      const profile = await resolveProfile(found.userId, token);
      if (profile) found = { ...found, username: profile.name, displayName: profile.displayName, avatarUrl: profile.avatarUrl };
    }
    if (!found.username && !loggedShape) {
      loggedShape = true;
      console.warn("[auth] token has no username; claims:", Object.keys(claims).sort().join(","));
    }
    return found;
  }

  function csrfFor(req: Request, found: AuthUser): string {
    if (found.csrfToken) return found.csrfToken;
    const token = cookie(req, "access_token");
    return token ? createHmac("sha256", token).update("sn-analytics-csrf").digest("hex") : "";
  }

  /** Always back to the canonical IAM host: request headers are never trusted to say where to return. */
  function loginUrl(req: Request): string | null {
    if (!config.iamHost) return null;
    const url = new URL(req.url);
    const back = `${config.iamHost}${config.basePath}${url.pathname}${url.search}`;
    return `${config.iamHost}/login/?${new URLSearchParams({ next_url: back })}`;
  }

  function unauthenticated(req: Request): Response {
    if (isNavigation(req)) {
      if (!config.iamHost) return new Response("Sign-in is not configured (IAM_HOST is unset).", { status: 503 });
      return Response.redirect(loginUrl(req)!, 302);
    }
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  function forbidden(req: Request, who: string, why: string): Response {
    if (isNavigation(req)) {
      return new Response(`${why}\n\nSigned in as: ${who || "unknown"}`, {
        status: 403,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      });
    }
    return Response.json({ error: why }, { status: 403 });
  }

  async function gate(req: Request): Promise<Response | null> {
    const found = await user(req);
    if (!found) return unauthenticated(req);
    const who = found.username || found.userId;
    const domain = emailDomain(found.username);
    if (!config.devUser && !config.allowedDomains.includes(domain)) {
      return forbidden(req, who, "This tool is limited to Workiva staff.");
    }
    if (isWrite(req)) {
      const allowed =
        config.writers.length === 0 ||
        config.writers.includes(found.username.toLowerCase()) ||
        config.writers.includes(found.userId.toLowerCase());
      if (!allowed) return forbidden(req, who, "You do not have permission to change data.");
      const expected = csrfFor(req, found);
      const provided = req.headers.get(CSRF_HEADER) ?? "";
      if (!expected || !provided || !safeEqual(provided, expected)) {
        return forbidden(req, who, "Missing or invalid CSRF token.");
      }
    }
    users.set(req, found);
    return null;
  }

  /** IAM sign-out, returning to the app (which then asks to sign in again). Null when IAM is not configured. */
  function logoutUrl(): string | null {
    if (!config.iamHost || config.devUser) return null;
    const back = `${config.iamHost}${config.basePath}/`;
    return `${config.iamHost}/s/iam-service/session/logout?${new URLSearchParams({ next_url: back })}`;
  }

  return { user, gate, csrfFor, logoutUrl };
}

/** Probe endpoints the platform calls without credentials. */
export function isPublicPath(pathname: string): boolean {
  return pathname.startsWith("/_wk/");
}

/** Wraps every function handler in a route table so nothing is served before the gate says so. */
export function guardRoutes<T extends Record<string, unknown>>(routes: T, auth: Authenticator): T {
  const wrap = (path: string, handler: unknown): unknown => {
    if (typeof handler !== "function") return handler;
    if (isPublicPath(path)) return handler;
    return async (req: Request, ...rest: unknown[]) => {
      const blocked = await auth.gate(req);
      if (blocked) return blocked;
      return (handler as (req: Request, ...rest: unknown[]) => unknown)(req, ...rest);
    };
  };
  const out: Record<string, unknown> = {};
  for (const [path, value] of Object.entries(routes)) {
    if (typeof value === "function") {
      out[path] = wrap(path, value);
    } else if (value && typeof value === "object" && !("index" in value)) {
      out[path] = Object.fromEntries(Object.entries(value).map(([method, handler]) => [method, wrap(path, handler)]));
    } else {
      out[path] = value;
    }
  }
  return out as T;
}
