import { expect, test } from "bun:test";
import { seedJsonUrl } from "./dataPath";
import { hydrateSeed, type SeedData } from "./seed";

test("seedJsonUrl points at the tracked catalog", () => {
  expect(seedJsonUrl.pathname.endsWith("/data/seed.json")).toBe(true);
});

test("hydrateSeed fills dashboard rollups and leaves volumes empty", () => {
  const seed: SeedData = {
    repos: [
      {
        repo: "wdesk_sdk",
        events: [
          {
            name: "General Experience Loading",
            legacy: ["GeneralExperienceLoadingEventV2"],
            status: "live",
            aiCategory: "general",
            aiAction: "experience-loading",
          },
          {
            name: "Missing Event",
            legacy: ["GoneEventV1"],
            status: "missing",
          },
        ],
      },
      { repo: "app_intelligence_dart", events: [] },
    ],
  };
  const data = hydrateSeed(seed);
  expect(data.provenance).toContain("seed.json");
  expect(data.volumeAsOf).toBeUndefined();
  expect(data.repos).toHaveLength(2);

  const sdk = data.repos[0]!;
  expect(sdk.total).toBe(2);
  expect(sdk.live).toBe(1);
  expect(sdk.counts).toEqual({ live: 1, missing: 1 });
  expect(sdk.volume30).toBe(0);
  expect(sdk.volume30Ai).toBe(0);
  expect(sdk.events[0]).toMatchObject({
    name: "General Experience Loading",
    v30: 0,
    v365: 0,
    dev30: 0,
    merged: false,
    pr: null,
    aiCategory: "general",
    aiAction: "experience-loading",
  });

  const empty = data.repos[1]!;
  expect(empty.total).toBe(0);
  expect(empty.events).toEqual([]);
  expect(empty.volume30).toBe(0);
});

test("hydrateSeed carries pillar, team, stakeholders and url when present", () => {
  const stakeholders = [
    { name: "Rob Becker", email: "rob@example.com", role: "primary" as const, approved: false },
    { name: null, email: null, role: "product" as const, approved: false },
  ];
  const data = hydrateSeed({
    repos: [
      {
        repo: "wdesk_sdk",
        pillar: "Frameworks",
        team: "Frontend Architecture",
        stakeholders,
        url: "https://github.com/Workiva/wdesk_sdk",
        events: [],
      },
      { repo: "tasker-ui", team: null, events: [] },
    ],
  });
  expect(data.repos[0]).toMatchObject({
    pillar: "Frameworks",
    team: "Frontend Architecture",
    stakeholders,
    url: "https://github.com/Workiva/wdesk_sdk",
  });
  const bare = data.repos[1]!;
  expect(bare.stakeholders).toBeUndefined();
  expect(bare.team).toBeUndefined();
  expect(bare.pillar).toBeUndefined();
});

test("every seed repo has at least one product stakeholder with a name and email, and nobody pre-approved", async () => {
  const seed = (await Bun.file(seedJsonUrl).json()) as SeedData;
  for (const r of seed.repos) {
    const list = r.stakeholders ?? [];
    expect(list.filter((s) => s.role === "primary").length).toBeLessThanOrEqual(1);
    const product = list.filter((s) => s.role === "product");
    expect(product.length).toBeGreaterThanOrEqual(1);
    for (const p of product) {
      expect(p.name).toBeTruthy();
      expect(p.email).toContain("@");
    }
    for (const s of list) {
      expect(s.approved).toBe(false);
      if (s.role === "primary") expect(s.email).toContain("@");
    }
    if (list.some((s) => s.role === "primary")) expect(list[0]!.role).toBe("primary");
  }
});
