import { expect, test } from "bun:test";
import { renderToString } from "react-dom/server";
import { AppHeader, RefreshProgress } from "./AppHeader";
import { VolumeWindowProvider } from "./VolumeWindowContext";

test("refresh progress names the current batch and how much is done", () => {
  const html = renderToString(
    <RefreshProgress completed={1} total={4} message="2026-08-17 – 2026-08-18 · Amplitude · events 1–100 of 400" />,
  );
  expect(html).toContain('role="progressbar"');
  expect(html).toContain('aria-valuenow="1"');
  expect(html).toContain('aria-valuemax="4"');
  expect(html).toContain("Amplitude · events 1–100 of 400");
  expect(html).toContain("width:25%");
});

test("header has an Apply button and no Refresh button", () => {
  const html = renderToString(
    <VolumeWindowProvider onData={() => {}}>
      <AppHeader theme="light" onToggleTheme={() => {}} />
    </VolumeWindowProvider>,
  );
  expect(html).toContain('aria-label="Apply date window"');
  expect(html).not.toContain("Refresh volumes");
  expect(html).not.toContain(">Refresh<");
  expect(html).toContain('aria-busy="false"');
});

test("the title and user menu sit above a second bar holding the controls", () => {
  const html = renderToString(
    <VolumeWindowProvider onData={() => {}}>
      <AppHeader theme="light" onToggleTheme={() => {}} />
    </VolumeWindowProvider>,
  );
  const title = html.indexOf("Analytics Migration");
  const tolerance = html.indexOf('aria-label="Diff tolerance"');
  expect(title).toBeGreaterThan(-1);
  expect(tolerance).toBeGreaterThan(title);
  // two bars: the controls are in a different bordered row than the title
  expect(html.slice(title, tolerance)).toContain("border-b");
});
