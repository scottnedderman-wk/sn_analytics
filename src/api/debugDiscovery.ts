/**
 * TEMPORARY: fetches the OIDC discovery document from inside the cluster (where the IAM service
 * is reachable) and returns it, so we can read the real endpoints. The URL comes only from
 * WORKIVA_IAM_DISCOVERY, never from the request. Remove once the auth approach is settled.
 */
export async function discoveryResponse(
  url: string | undefined,
  fetchImpl: (input: string, init?: { signal?: AbortSignal }) => Promise<Response> = fetch,
): Promise<{ status: number; body: unknown }> {
  if (!url) return { status: 500, body: { error: "WORKIVA_IAM_DISCOVERY is not set" } };
  try {
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(5000) });
    const text = await res.text();
    let document: unknown = text;
    try {
      document = JSON.parse(text);
    } catch {
      document = text.slice(0, 2000);
    }
    return { status: 200, body: { url, upstreamStatus: res.status, document } };
  } catch (err) {
    return { status: 502, body: { url, error: err instanceof Error ? err.message : String(err) } };
  }
}

export function debugDiscoveryRoutes() {
  return {
    "/api/debug/oidc-discovery": {
      async GET() {
        const { status, body } = await discoveryResponse(process.env.WORKIVA_IAM_DISCOVERY);
        return Response.json(body, { status });
      },
    },
  };
}
