import { expect, test } from "bun:test";
import { type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { VolumeWindowProvider } from "@/app/VolumeWindowContext";
import { AppDetail, EventRow, GitHubLine } from "./AppDetail";
import type { MigrationEvent, RepoRecord } from "@/lib/model";

function renderDetail(node: ReactNode): string {
  return renderToString(
    <MemoryRouter>
      <VolumeWindowProvider onData={() => {}}>{node}</VolumeWindowProvider>
    </MemoryRouter>,
  );
}

const event = (over: Partial<MigrationEvent> = {}): MigrationEvent => ({
  name: "Clicked Save",
  legacy: ["SaveEventV1"],
  status: "live",
  v30: 100,
  v365: 500,
  dev30: 0,
  merged: false,
  pr: null,
  amp_count: 1,
  ss_error: "",
  queried: 0,
  ...over,
});

const repo = (over: Partial<RepoRecord> = {}): RepoRecord => ({
  repo: "w_outline",
  events: [event()],
  counts: { live: 1 },
  total: 1,
  live: 1,
  volume30: 100,
  sources: ["burn"],
  prs: [],
  inv_mapped: 1,
  inv_unmapped: 0,
  ...over,
});

test("GitHub line links each real name to that person's profile", () => {
  const html = renderToString(
    <GitHubLine
      repo="w_outline"
      contributors={[
        { name: "Rachael Reimanis", login: "rachaelreimanis-wk" },
        { name: "Grace Hopper", login: "grace" },
      ]}
    />,
  );
  const repoLink = html.indexOf('href="https://github.com/Workiva/w_outline"');
  const person = html.indexOf('href="https://github.com/rachaelreimanis-wk"');
  expect(repoLink).toBeGreaterThan(-1);
  expect(person).toBeGreaterThan(repoLink);
  expect(html).toContain(">Rachael Reimanis</a>");
  expect(html).toContain('href="https://github.com/grace"');
  expect(html).toContain(">Grace Hopper</a>");

  const empty = renderToString(<GitHubLine repo="w_outline" contributors={[]} />);
  expect(empty).toContain(">GitHub ↗</a>");
  expect(empty).not.toContain("Rachael Reimanis");
});

test("detail table omits Usage, GitHub, Match, and the row refresh icon", () => {
  const html = renderDetail(
    <AppDetail
      repo={repo({
        events: [event({ queried: 4, merged: true, pr: "https://example.com/pr/1" })],
      })}
      onTip={() => {}}
    />,
  );
  const amplitude = html.indexOf("Amplitude Event");
  const ampVol = html.indexOf("Amp Vol");
  const appIntel = html.indexOf("App Intel Event");
  const aiVol = html.indexOf("AI Vol");
  const diff = html.indexOf(">Diff<");
  const status = html.indexOf(">Status<");
  expect(amplitude).toBeGreaterThan(-1);
  expect(ampVol).toBeGreaterThan(amplitude);
  expect(appIntel).toBeGreaterThan(ampVol);
  expect(aiVol).toBeGreaterThan(appIntel);
  expect(diff).toBeGreaterThan(aiVol);
  expect(status).toBeGreaterThan(diff);
  expect(html).not.toContain("30d volume");
  expect(html).not.toContain("New (Amplitude) event");
  expect(html).not.toContain("Legacy name");
  expect(html).toContain('aria-label="Example Clicked Save"');
  expect(html).toContain('aria-label="Inspect Clicked Save"');
  expect(html).toContain('title="Show an example event from both systems"');
  expect(html).toContain('title="Compare daily Amplitude and App Intel volume"');
  expect(html.indexOf('aria-label="Example Clicked Save"')).toBeLessThan(html.indexOf('aria-label="Inspect Clicked Save"'));
  expect(html).toContain(">events</span>");
  expect(html).not.toContain("30d events");
  expect(html).not.toContain("Refresh all");
  expect(html).not.toContain("Last refreshed");
  expect(html).not.toContain(">Usage<");
  expect(html).not.toContain(">GitHub<");
  expect(html).not.toContain(">Match<");
  expect(html).not.toContain("Refresh comparison");
  expect(html).not.toContain("queries");
  expect(html).not.toContain("https://example.com/pr/1");
});

test("Amp Vol and AI Vol show each event's volumes", () => {
  const html = renderDetail(
    <AppDetail repo={repo({ events: [event({ v30: 1000, ai30: 2000 })] })} onTip={() => {}} />,
  );
  expect(html).toContain(">1K<");
  expect(html).toContain(">2K<");
  expect(html).toContain(">-100%<");
  expect(html).toContain("color:var(--st-critical-ink)");

  const matched = renderDetail(
    <AppDetail repo={repo({ events: [event({ v30: 1000, ai30: 1000 })] })} onTip={() => {}} />,
  );
  expect(matched).toContain(">0%<");
  expect(matched).toContain("color:var(--st-good-ink)");

  const missing = renderDetail(
    <AppDetail repo={repo({ events: [event({ v30: 1000, ai30: null })] })} onTip={() => {}} />,
  );
  expect(missing).toContain(">1K<");
  expect(missing).toContain(">—</span>");
  expect(missing).not.toContain(">2K<");
});

test("shared identities are labeled and only unexplained rows can be analyzed", () => {
  const html = renderDetail(
    <AppDetail
      repo={repo({
        events: [
          event({ name: "Expand", v30: 1000, ai30: 2000, aiCategory: "outline", aiAction: "expand" }),
          event({ name: "Collapse", v30: 1000, ai30: 2000, aiCategory: "outline", aiAction: "expand" }),
          event({ name: "Remove", v30: 1000, ai30: 1400, aiCategory: "outline", aiAction: "remove" }),
          event({ name: "Cancel", v30: 0, ai30: 50, aiCategory: "outline", aiAction: "cancel" }),
        ],
        total: 4,
      })}
      onTip={() => {}}
    />,
  );
  expect(html).toContain(">0%<");
  expect(html).not.toContain(">Shared<");
  expect(html).toContain("No Amplitude volume");
  expect(html).toContain("2 shared identities · 1 no Amplitude volume · 1 unexplained");
  expect(html).toContain('aria-label="Analyze Remove"');
  expect(html).toContain('title="Analyze why this volume is outside tolerance"');
  expect(html).not.toContain('aria-label="Analyze Expand"');
  expect(html).not.toContain('aria-label="Analyze Cancel"');
  const start = html.indexOf('data-group="start"');
  const end = html.indexOf('data-group="end"');
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  expect(html.slice(start, end)).toContain("Collapse");
  expect(html.slice(start, end)).not.toContain("Remove");
  expect(html.indexOf(">Collapse<")).toBeLessThan(html.indexOf(">Expand<"));
});

test("a shared group shows one summed diff and keeps zero-amplitude rows labeled", () => {
  const html = renderDetail(
    <AppDetail
      repo={repo({
        events: [
          event({
            name: "Initiate",
            v30: 149000,
            ai30: 224000,
            legacy: ["OutlineRenameNodeEventV1"],
            aiCategory: "outline",
            aiAction: "rename-node",
          }),
          event({
            name: "Confirm Rename",
            v30: 76000,
            ai30: 224000,
            legacy: ["OutlineRenameNodeEventV1"],
            aiCategory: "outline",
            aiAction: "rename-node",
          }),
          event({
            name: "Cancel Rename",
            v30: 306,
            ai30: 224000,
            legacy: ["OutlineRenameNodeEventV1"],
            aiCategory: "outline",
            aiAction: "rename-node",
          }),
          event({
            name: "Cancel",
            v30: 0,
            ai30: 224000,
            legacy: ["OutlineRenameNodeEventV1"],
            aiCategory: "outline",
            aiAction: "rename-node",
          }),
          event({
            name: "As Child",
            v30: 0,
            ai30: 224000,
            legacy: ["OutlineRenameNodeEventV1", "OutlineRearrangeNodeEventV1"],
            aiCategory: "outline",
            aiAction: "rename-node",
          }),
        ],
        total: 5,
      })}
      onTip={() => {}}
    />,
  );
  expect(html).toContain(">1%<");
  expect(html).toContain("color:var(--st-good-ink)");
  expect(html.match(/OutlineRenameNodeEventV1/g)).toHaveLength(1);
  expect(html.match(/>224K</g)).toHaveLength(1);
  expect(html).toContain(">OutlineRearrangeNodeEventV1</span>");
  expect(html.match(/No Amplitude volume/g)).toHaveLength(2);
});

test("App Intel event names each sit on their own line", () => {
  const html = renderDetail(
    <AppDetail
      repo={repo({
        events: [event({ legacy: ["OutlineAddNewNodeEventV1", "OutlineRearrangeNodeEventV1"] })],
      })}
      onTip={() => {}}
    />,
  );
  expect(html).toContain(">OutlineAddNewNodeEventV1</span>");
  expect(html).toContain(">OutlineRearrangeNodeEventV1</span>");
  expect(html).not.toContain("OutlineAddNewNodeEventV1, OutlineRearrangeNodeEventV1");
});

function buttonOpenTag(html: string, label: string): string {
  const start = html.indexOf(`aria-label="${label}"`);
  const tag = html.lastIndexOf("<button", start);
  return html.slice(tag, html.indexOf(">", start));
}

test("cached analysis and example icons are green", () => {
  const row = (cached: { analysis?: boolean; example?: boolean }) =>
    renderToString(
      <EventRow
        ev={event({ name: "Open Workspace", v30: 100, ai30: 140 })}
        query=""
        tolerance={5}
        reason={null}
        band="none"
        shade={0}
        share="own"
        sharedDiff={null}
        extraNames={[]}
        onExample={() => {}}
        onInspect={() => {}}
        onAnalyze={() => {}}
        analysisCached={cached.analysis}
        exampleCached={cached.example}
      />,
    );

  const cached = row({ analysis: true, example: true });
  expect(buttonOpenTag(cached, "Analyze Open Workspace")).toContain("color:var(--st-good-ink)");
  expect(buttonOpenTag(cached, "Example Open Workspace")).toContain("color:var(--st-good-ink)");
  expect(buttonOpenTag(cached, "Inspect Open Workspace")).not.toContain("color:var(--st-good-ink)");

  const fresh = row({});
  expect(buttonOpenTag(fresh, "Analyze Open Workspace")).not.toContain("color:var(--st-good-ink)");
  expect(buttonOpenTag(fresh, "Example Open Workspace")).not.toContain("color:var(--st-good-ink)");
});

test("a disabled event is dimmed and labelled, and offers Enable; enabled rows offer Disable", () => {
  const row = (ev: MigrationEvent) =>
    renderDetail(
      <table>
        <tbody>
          <EventRow ev={ev} query="" tolerance={5} reason={null} band="none" shade={0} share="own" sharedDiff={null}
            extraNames={[]} onExample={() => {}} onInspect={() => {}} onAnalyze={null} onToggleDisabled={() => {}} />
        </tbody>
      </table>,
    );
  const off = row(event({ disabled: true }));
  expect(off).toContain('data-disabled="true"');
  expect(off).toContain("opacity:0.25");
  expect(off).toContain(">disabled<");
  expect(off).toContain('aria-label="Enable Clicked Save"');
  const on = row(event({ disabled: false }));
  expect(on).not.toContain("data-disabled");
  expect(on).not.toContain("opacity:0.25");
  expect(on).toContain('aria-label="Disable Clicked Save"');
});

test("read-only catalog events (no disabled flag) show no toggle", () => {
  const html = renderDetail(<AppDetail repo={repo()} onTip={() => {}} />);
  expect(html).not.toContain('aria-label="Disable ');
  expect(html).not.toContain('aria-label="Enable ');
});

test("filter above the table offers All and a Concerns count that skips disabled events", () => {
  const events = [
    event({ name: "ok", status: "live", v30: 100, ai30: 100 }),
    event({ name: "bad", status: "live", v30: 100, ai30: 10 }),
    event({ name: "gone", status: "missing", v30: 0 }),
    event({ name: "off", status: "missing", v30: 0, disabled: true }),
  ];
  const html = renderDetail(<AppDetail repo={repo({ events, total: 3 })} onTip={() => {}} />);
  const group = html.indexOf('aria-label="Filter events"');
  expect(group).toBeGreaterThan(-1);
  expect(group).toBeLessThan(html.indexOf("<table"));
  expect(html).toContain(">All<");
  expect(html).toContain(">Concerns (2)<");
});
