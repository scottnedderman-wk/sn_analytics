/**
 * TEMPORARY: reports which request headers and cookies reach the app, by name only, so we can
 * tell whether the platform forwards an auth token. Never returns header or cookie values.
 * Remove once the auth approach is settled.
 */
export function debugHeadersResponse(headers: Headers) {
  const authorization = headers.get("authorization");
  const [scheme, credential] = authorization?.split(/\s+/, 2) ?? [];
  const cookieNames = (headers.get("cookie") ?? "")
    .split(";")
    .map((part) => part.split("=")[0]?.trim())
    .filter((name): name is string => Boolean(name));
  const headerNames: string[] = [];
  headers.forEach((_value, name) => headerNames.push(name));
  return {
    headerNames: headerNames.sort(),
    authorization: authorization
      ? { scheme: scheme ?? "", looksLikeJwt: (credential ?? "").split(".").length === 3 }
      : null,
    cookieNames: [...new Set(cookieNames)].sort(),
  };
}

export function debugHeadersRoutes() {
  return {
    "/api/debug/headers": {
      GET(req: Request) {
        return Response.json(debugHeadersResponse(req.headers));
      },
    },
  };
}
