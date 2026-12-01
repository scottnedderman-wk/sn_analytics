import { expect, test } from "bun:test";
import { renderToString } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { VolumeWindowProvider } from "@/app/VolumeWindowContext";
import type { DashboardData } from "@/lib/model";
import { Dashboard } from "./Dashboard";

const data: DashboardData = {
  provenance: "mapping",
  volumeAsOf: "2026-09-13",
  volumeRefreshedAt: "2026-09-13T00:00:00.000Z",
  repos: [
    {
      repo: "wdesk_sdk",
      events: [
        {
          name: "Clicked Save",
          legacy: [],
          status: "live",
          v30: 1500,
          v365: 1500,
          dev30: 0,
          merged: false,
          pr: null,
          amp_count: 1,
          ss_error: "",
          queried: 0,
        },
      ],
      counts: { live: 1 },
      total: 1,
      live: 1,
      volume30: 1500,
      volume30Ai: 1600,
      sources: [],
      prs: [],
      inv_mapped: 0,
      inv_unmapped: 0,
    },
  ],
};

test("homepage shows Amp vs AI card totals and no Refresh button", () => {
  const html = renderToString(
    <MemoryRouter>
      <VolumeWindowProvider onData={() => {}}>
        <Dashboard data={data} onTip={() => {}} />
      </VolumeWindowProvider>
    </MemoryRouter>,
  );
  expect(html).not.toContain("Refresh");
  expect(html).not.toContain("user_analytics");
  expect(html).toContain("Amp");
  expect(html).toContain("AI");
  expect(html).toContain("2K");
  expect(html).toContain("grid-cols-4");
  expect(html).not.toContain("grid-cols-2");
  const count = html.indexOf('role="status"');
  const toggle = html.indexOf('aria-controls="status-legend"');
  const legend = html.indexOf("Status legend");
  const card = html.indexOf("wdesk_sdk");
  expect(count).toBeGreaterThan(-1);
  expect(toggle).toBeGreaterThan(count);
  expect(legend).toBeGreaterThan(toggle);
  expect(card).toBeGreaterThan(legend);
  expect(html).toContain('aria-expanded="false"');
  expect(html).toContain("Excluding blocked &amp; dev");
  expect(html).toContain('id="status-legend"');
  expect(html).toContain('hidden=""');
});

function renderDashboard(d: DashboardData) {
  return renderToString(
    <MemoryRouter>
      <VolumeWindowProvider onData={() => {}}>
        <Dashboard data={d} onTip={() => {}} />
      </VolumeWindowProvider>
    </MemoryRouter>,
  );
}

test("repo card shows the contact name left of the live percentage", () => {
  const withContact: DashboardData = {
    ...data,
    repos: [
      {
        ...data.repos[0]!,
        stakeholders: [
          { name: "Dev Person", email: null, role: "developer", approved: false },
          { name: "Rob Becker", email: "rob@example.com", role: "primary", approved: false },
        ],
      },
    ],
  };
  const html = renderDashboard(withContact);
  const name = html.indexOf("Rob Becker");
  expect(html.slice(html.indexOf("repo-summary"), html.indexOf("100<!-- -->%"))).not.toContain("Dev Person");
  const pct = html.indexOf("100<!-- -->%", html.indexOf("wdesk_sdk"));
  expect(name).toBeGreaterThan(-1);
  expect(pct).toBeGreaterThan(name);
  expect(html).toContain('title="Rob Becker (primary)"');
});

test("repo card shows a dash when there is no contact", () => {
  const html = renderDashboard({ ...data, repos: [{ ...data.repos[0]!, stakeholders: undefined }] });
  expect(html).not.toContain("Rob Becker");
  expect(html).toContain(">—<");
});

test("stakeholder filter lists every distinct named stakeholder, sorted", () => {
  const mk = (repo: string, ...people: [string | null, "primary" | "developer" | "product"][]) => ({
    ...data.repos[0]!,
    repo,
    stakeholders: people.map(([name, role]) => ({
      name,
      email: null,
      role,
      approved: false,
    })),
  });
  const html = renderDashboard({
    ...data,
    repos: [
      mk("a", ["Zed Zeta", "primary"], ["Amy Alpha", "developer"], [null, "product"]),
      mk("b", ["Bob Beta", "primary"], ["Amy Alpha", "developer"]),
    ],
  });
  expect(html).toContain('aria-label="Filter by stakeholder"');
  expect(html).not.toContain('aria-label="Filter by contact"');
  const start = html.indexOf('aria-label="Filter by stakeholder"');
  const select = html.slice(start, html.indexOf("</select>", start));
  const names = [...select.matchAll(/<option[^>]*>([^<]*)<\/option>/g)].map((m) => m[1]);
  expect(names).toEqual(["All", "Amy Alpha", "Bob Beta", "Zed Zeta"]);
  expect(html).toContain("text-left");
});

test("app card drop-down lists stakeholders before the events table", () => {
  const html = renderDashboard({
    ...data,
    repos: [
      {
        ...data.repos[0]!,
        stakeholders: [
          { name: "Rob Becker", email: "rob@example.com", role: "primary", approved: false },
          { name: "Dev Person", email: null, role: "developer", approved: false },
          { name: null, email: null, role: "product", approved: false },
        ],
      },
    ],
  });
  const section = html.indexOf('aria-label="Stakeholders"');
  expect(section).toBeGreaterThan(-1);
  expect(html).not.toContain("live by volume");
  expect(html).not.toContain("Clicked Save");
  expect(html).toContain(">Primary<");
  expect(html).toContain(">Developer<");
  expect(html).toContain(">Product<");
  expect(html).toContain('aria-checked="false"');
  expect(html).toContain('aria-label="Approve Dev Person"');
  expect(html).toContain('aria-label="Approve Product"');
});

test("approval badge is derived: none, partial, then full with one approved per role", () => {
  const person = (role: "primary" | "developer" | "product", approved: boolean) => ({
    name: role === "product" ? null : `${role} person`,
    email: null,
    role,
    approved,
  });
  const badge = (stakeholders: ReturnType<typeof person>[]) =>
    renderDashboard({ ...data, repos: [{ ...data.repos[0]!, stakeholders }] }).match(
      /data-approval="(\w+)"/,
    )?.[1];

  expect(badge([person("primary", false), person("developer", false), person("product", false)])).toBe("none");
  expect(badge([person("primary", true), person("developer", false), person("product", false)])).toBe("partial");
  expect(badge([person("primary", true), person("developer", true), person("product", true)])).toBe("full");
  // Everyone approved, but no developer present: not fully approved.
  expect(badge([person("primary", true), person("product", true)])).toBe("partial");
  // One approved per role is enough, even with unapproved extras.
  expect(
    badge([person("primary", true), person("developer", true), person("developer", false), person("product", true)]),
  ).toBe("full");
});

test("filter bar has Approve status left of Event status, and no event sort", () => {
  const html = renderDashboard(data);
  const approve = html.indexOf("Approve status");
  const event = html.indexOf("Event status");
  const stakeholder = html.indexOf(">Stakeholder<");
  expect(approve).toBeGreaterThan(-1);
  expect(event).toBeGreaterThan(approve);
  expect(stakeholder).toBeGreaterThan(event);
  expect(html).not.toContain("Filter status");
  expect(html).not.toContain("Sort events");
  const start = html.indexOf('aria-label="Filter by approval status"');
  const select = html.slice(start, html.indexOf("</select>", start));
  const options = [...select.matchAll(/<option[^>]*>([^<]*)<\/option>/g)].map((m) => m[1]);
  expect(options).toEqual(["All", "Not approved", "Partially approved", "Fully approved"]);
});

test("Expand/Collapse all sit left of the legend toggle, below the filter bar", () => {
  const html = renderDashboard(data);
  const stakeholder = html.indexOf(">Stakeholder<");
  const expand = html.indexOf(">Expand all<");
  const collapse = html.indexOf(">Collapse all<");
  const toggle = html.indexOf('aria-controls="status-legend"');
  expect(expand).toBeGreaterThan(html.indexOf('role="status"'));
  expect(expand).toBeGreaterThan(stakeholder);
  expect(collapse).toBeGreaterThan(expand);
  expect(toggle).toBeGreaterThan(collapse);
});

const person = (id: number | undefined, name: string, role: "primary" | "developer" | "product") => ({
  ...(id === undefined ? {} : { id }),
  name,
  email: `${name.split(" ")[0]!.toLowerCase()}@example.com`,
  role,
  approved: false,
});

test("database-backed catalog shows an add icon in the header and edit/remove icons on each row", () => {
  const html = renderDashboard({
    ...data,
    repos: [{ ...data.repos[0]!, stakeholders: [person(1, "Rob Becker", "primary"), person(2, "Dev Person", "developer")] }],
  });
  const heading = html.indexOf(">Stakeholders</h3>");
  const add = html.indexOf('aria-label="Add stakeholder"');
  const headers = html.indexOf(">Role<");
  expect(add).toBeGreaterThan(heading);
  expect(add).toBeLessThan(headers);
  for (const name of ["Rob Becker", "Dev Person"]) {
    expect(html).toContain(`aria-label="Edit ${name}"`);
    expect(html).toContain(`aria-label="Remove ${name}"`);
  }
  expect(html.match(/aria-label="Edit /g)).toHaveLength(2);
});

test("read-only catalog (no database ids) hides add, edit and remove but keeps approval toggles", () => {
  const html = renderDashboard({
    ...data,
    repos: [{ ...data.repos[0]!, stakeholders: [person(undefined, "Rob Becker", "primary")] }],
  });
  expect(html).not.toContain("Add stakeholder");
  expect(html).not.toContain('aria-label="Edit ');
  expect(html).not.toContain('aria-label="Remove ');
  expect(html).toContain('aria-label="Approve Rob Becker"');
});

test("a repo with no stakeholders still offers add when the catalog is editable", () => {
  const html = renderDashboard({
    ...data,
    repos: [
      { ...data.repos[0]!, stakeholders: [person(1, "Rob Becker", "primary")] },
      { ...data.repos[0]!, repo: "empty_repo", stakeholders: [] },
    ],
  });
  expect(html.match(/aria-label="Add stakeholder"/g)).toHaveLength(2);
});

test("a sort dropdown sits left of Expand all with the four orderings, repo name first", () => {
  const html = renderDashboard(data);
  const sort = html.indexOf('aria-label="Sort applications"');
  expect(sort).toBeGreaterThan(-1);
  expect(sort).toBeLessThan(html.indexOf("Expand all"));
  const labels = ["Repo name", "Amplitude volume", "AppIntel volume", "Live event %"].map((l) =>
    html.indexOf(`>${l}</option>`),
  );
  expect(labels.every((i) => i > sort)).toBe(true);
  expect(labels).toEqual([...labels].sort((a, b) => a - b));
});
