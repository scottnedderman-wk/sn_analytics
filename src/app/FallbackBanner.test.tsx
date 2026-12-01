import { expect, test } from "bun:test";
import { renderToString } from "react-dom/server";
import { FallbackBanner } from "./FallbackBanner";

test("shows a stale-data banner only when running on the fallback", () => {
  expect(renderToString(<FallbackBanner status={null} />)).toBe("");
  expect(renderToString(<FallbackBanner status={{ mode: "postgres" }} />)).toBe("");
  const unavailable = renderToString(<FallbackBanner status={{ mode: "fallback", reason: "unavailable" }} />);
  expect(unavailable).toContain("Stale data");
  expect(unavailable).toContain("database is unavailable");
  expect(renderToString(<FallbackBanner status={{ mode: "fallback", reason: "not-configured" }} />)).toContain(
    "No database is configured",
  );
});
