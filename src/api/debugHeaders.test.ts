import { expect, test } from "bun:test";
import { debugHeadersResponse } from "./debugHeaders";

test("reports header and cookie names without values", () => {
  const out = debugHeadersResponse(
    new Headers({ "x-forwarded-for": "10.0.0.1", cookie: "session=abc123; theme=dark; session=again" }),
  );
  expect(out.headerNames).toEqual(["cookie", "x-forwarded-for"]);
  expect(out.cookieNames).toEqual(["session", "theme"]);
  expect(out.authorization).toBeNull();
  const text = JSON.stringify(out);
  expect(text).not.toContain("abc123");
  expect(text).not.toContain("10.0.0.1");
});

test("reports only the auth scheme and whether the credential looks like a JWT", () => {
  const out = debugHeadersResponse(new Headers({ authorization: "Bearer aaa.bbb.ccc" }));
  expect(out.authorization).toEqual({ scheme: "Bearer", looksLikeJwt: true });
  expect(JSON.stringify(out)).not.toContain("aaa");
  expect(debugHeadersResponse(new Headers({ authorization: "Basic abc" })).authorization).toEqual({
    scheme: "Basic",
    looksLikeJwt: false,
  });
});
