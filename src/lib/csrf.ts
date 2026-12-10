import { withBase } from "./basePath";

export const CSRF_HEADER = "X-SN-Analytics-CSRF";

let token: Promise<string> | null = null;

/** The CSRF token for this session, fetched once from /api/me. */
async function csrfToken(): Promise<string> {
  token ??= fetch(withBase("/api/me"))
    .then(async (res) => {
      const body = (await res.json().catch(() => null)) as { csrfToken?: string } | null;
      if (!res.ok || !body?.csrfToken) throw new Error(`Could not start a session (${res.status})`);
      return body.csrfToken;
    })
    .catch((err) => {
      token = null;
      throw err;
    });
  return token;
}

/** fetch for calls that change data: adds the CSRF header the server requires. */
export async function writeFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set(CSRF_HEADER, await csrfToken());
  return fetch(input, { ...init, headers });
}
