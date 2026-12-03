import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openAppDatabase } from "./db";
import { AI_SOURCE_VERSION, markVolumeDaysFetched, missingVolumeDays, putVolumeDaily } from "./eventVolumeCache";
import {
  aiHomepageCellsSql,
  aiHomepageDailySql,
  aiHomepageVolumeSql,
  ampHomepageDailySql,
  ampHomepageVolumeSql,
  refreshHomepageData,
} from "./homepageRefresh";
import type { DashboardData } from "./model";
import type { FetchImpl } from "./snowflakeEvents";

async function tmpDb() {
  const dir = mkdtempSync(join(tmpdir(), "sn-analytics-"));
  const db = await openAppDatabase(join(dir, "app.sqlite"));
  return { dir, db };
}

const window = { start: "2026-07-26", end: "2026-08-24" };

test("ampHomepageVolumeSql groups by source_event_type and restricts to mapped names", async () => {
  const sql = ampHomepageVolumeSql(window, ["General Experience Loading", "O'Brien"]);
  expect(sql).toContain("gold_prod.marts.fct_amplitude_events");
  expect(sql).toContain("source_event_type");
  expect(sql).toContain("is_amplitude_generated_event = FALSE");
  expect(sql).toContain("environment IN ('us','eu','apac')");
  expect(sql).toContain("2026-07-26");
  expect(sql).toContain("2026-08-24");
  expect(sql).toContain("GROUP BY 1");
  expect(sql).toContain("'General Experience Loading'");
  expect(sql).toContain("'O''Brien'");
});

test("ampHomepageVolumeSql with empty names uses AND FALSE", async () => {
  const sql = ampHomepageVolumeSql(window, []);
  expect(sql).toContain("AND FALSE");
  expect(sql).not.toContain("IN ()");
});

test("aiHomepageVolumeSql dedicated identities aggregate without grouping by event", async () => {
  const sql = aiHomepageVolumeSql(window, [
    { aiCategory: "general", aiAction: "experience-loading" },
    { aiCategory: "workspace", aiAction: "create" },
  ]);
  expect(sql).toContain("NULL AS ev");
  expect(sql).toContain("(category, action) IN (('general','experience-loading'),('workspace','create'))");
  expect(sql).toContain("GROUP BY 1, 2");
  expect(sql).not.toContain("GROUP BY 1, 2, 3");
  expect(sql).not.toContain("dimensions:event::VARCHAR");
});

test("aiHomepageVolumeSql named identities compact event filters per pair", async () => {
  const sql = aiHomepageVolumeSql(window, [
    { aiCategory: "shell", aiAction: "generic-analytic", aiEvent: "aboutWorkiva" },
    { aiCategory: "shell", aiAction: "generic-analytic", aiEvent: "O'Brien" },
  ]);
  expect(sql).toContain("dimensions:event::VARCHAR IN ('aboutWorkiva','O''Brien')");
  expect(sql).toContain("GROUP BY 1, 2, 3");
});

test("aiHomepageVolumeSql remainder identity aggregates without grouping by event", async () => {
  const sql = aiHomepageVolumeSql(window, [
    { aiCategory: "shell", aiAction: "generic-analytic", aiEventExclude: ["aboutWorkiva"] },
  ]);
  expect(sql).toContain("NOT IN ('aboutWorkiva')");
  expect(sql).toContain("NOT LIKE 'progressItem.%'");
  expect(sql).toContain("NULL AS ev");
  expect(sql).not.toContain("GROUP BY 1, 2, 3");
});

test("aiHomepageVolumeSql with empty identities uses AND FALSE", async () => {
  const sql = aiHomepageVolumeSql(window, []);
  expect(sql).toContain("AND FALSE");
  expect(sql).not.toContain("IN ()");
});

test("ampHomepageDailySql restricts to preview names", async () => {
  const sql = ampHomepageDailySql(window, ["General Experience Loading", "O'Brien"]);
  expect(sql).toContain("event_date");
  expect(sql).toContain("TO_CHAR(event_date, 'YYYY-MM-DD')");
  expect(sql).toContain("'General Experience Loading'");
  expect(sql).toContain("'O''Brien'");
  expect(sql).toContain("GROUP BY 1, 2");
});

test("ampHomepageDailySql with empty names uses AND FALSE", async () => {
  const sql = ampHomepageDailySql(window, []);
  expect(sql).toContain("AND FALSE");
  expect(sql).not.toContain("IN ()");
});

test("ampHomepageDailySql with missing days uses IN", async () => {
  const sql = ampHomepageDailySql(window, ["General Experience Loading"], ["2026-08-17", "2026-08-18"]);
  expect(sql).toContain("event_date IN ('2026-08-17','2026-08-18')");
  expect(sql).not.toContain("BETWEEN");
});

test("aiHomepageDailySql dedicated identities aggregate without grouping by event", async () => {
  const sql = aiHomepageDailySql(window, [
    { aiCategory: "general", aiAction: "experience-loading" },
  ]);
  expect(sql).toContain("NULL AS ev");
  expect(sql).toContain("GROUP BY 1, 2, 4");
  expect(sql).not.toContain("GROUP BY 1, 2, 3, 4");
});

test("aiHomepageDailySql with empty identities uses AND FALSE", async () => {
  const sql = aiHomepageDailySql(window, []);
  expect(sql).toContain("AND FALSE");
  expect(sql).not.toContain("IN ()");
});

test("aiHomepageDailySql remainder identity aggregates without grouping by event", async () => {
  const sql = aiHomepageDailySql(window, [
    { aiCategory: "shell", aiAction: "generic-analytic", aiEventExclude: ["aboutWorkiva"] },
  ]);
  expect(sql).toContain("NOT IN ('aboutWorkiva')");
  expect(sql).toContain("NOT LIKE 'progressItem.%'");
  expect(sql).toContain("NULL AS ev");
  expect(sql).not.toContain("GROUP BY 1, 2, 3, 4");
});

test("refreshHomepageData fetches missing days then reads from sqlite", async () => {
  const { dir, db } = await tmpDb();
  try {
    const data: DashboardData = { provenance: "t", repos: [] };
    let calls = 0;
    const fetchImpl: FetchImpl = async () => {
      calls += 1;
      return new Response(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    };
    const window = { start: "2026-08-17", end: "2026-08-18" };
    const out = await refreshHomepageData({
      db,
      window,
      readData: () => data,
      credsFromEnv: () => ({ pat: "tok" }),
      fetchImpl,
      now: () => new Date("2026-08-26T16:00:00Z"),
    });
    expect(out.volumeAsOf).toBe("2026-08-18");
    expect(out.volumeWindowDays).toBe(2);
    expect(out.volumeRefreshedAt).toBe("2026-08-26T16:00:00.000Z");
    expect(calls).toBe(0);
    expect(await missingVolumeDays(db, "amp", window)).toEqual([]);
    expect(await missingVolumeDays(db, "ai", window)).toEqual([]);
  } finally {
    await db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("refreshHomepageData skips Snowflake when the window is already cached", async () => {
  const { dir, db } = await tmpDb();
  try {
    const window = { start: "2026-08-17", end: "2026-08-18" };
    const data: DashboardData = {
      provenance: "t",
      repos: [
        {
          repo: "wdesk_sdk",
          events: [
            {
              name: "General Experience Loading",
              legacy: [],
              status: "missing",
              v30: 0,
              v365: 0,
              dev30: 0,
              merged: false,
              pr: null,
              amp_count: null,
              ss_error: "",
              queried: 0,
              aiCategory: "general",
              aiAction: "experience-loading",
            },
          ],
          counts: { missing: 1 },
          total: 1,
          live: 0,
          volume30: 0,
          sources: [],
          prs: [],
          inv_mapped: 0,
          inv_unmapped: 0,
        },
      ],
    };
    await markVolumeDaysFetched(db, "amp", ["2026-08-17", "2026-08-18"], "2026-08-26T00:00:00.000Z");
    await markVolumeDaysFetched(db, "ai", ["2026-08-17", "2026-08-18"], "2026-08-26T00:00:00.000Z");
    await db`INSERT INTO meta (key, value) VALUES ('ai_source', ${AI_SOURCE_VERSION})`;
    await putVolumeDaily(db, [
      {
        source: "amp",
        repo: "wdesk_sdk",
        eventName: "General Experience Loading",
        day: "2026-08-17",
        count: 4,
        fetchedAt: "2026-08-26T00:00:00.000Z",
      },
      {
        source: "ai",
        repo: "wdesk_sdk",
        eventName: "General Experience Loading",
        day: "2026-08-18",
        count: 6,
        fetchedAt: "2026-08-26T00:00:00.000Z",
      },
    ]);
    let calls = 0;
    const out = await refreshHomepageData({
      db,
      window,
      readData: () => data,
      credsFromEnv: () => ({ pat: "tok" }),
      fetchImpl: async () => {
        calls += 1;
        return Response.json({ data: [] });
      },
      now: () => new Date("2026-08-26T16:00:00Z"),
    });
    expect(calls).toBe(0);
    expect(out.repos[0]!.events[0]!.v30).toBe(4);
    expect(out.repos[0]!.events[0]!.ai30).toBe(6);
    expect(out.repos[0]!.volume30).toBe(4);
  } finally {
    await db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("refreshHomepageData volume SQL is bounded to mapped names and identities", async () => {
  const data: DashboardData = {
    provenance: "t",
    repos: [
      {
        repo: "wdesk_sdk",
        events: [
          {
            name: "About Workiva",
            legacy: [],
            status: "live",
            v30: 1,
            v365: 1,
            dev30: 0,
            merged: false,
            pr: null,
            amp_count: null,
            ss_error: "",
            queried: 0,
            aiCategory: "shell",
            aiAction: "generic-analytic",
            aiEvent: "aboutWorkiva",
          },
          {
            name: "Shell Generic Analytic",
            legacy: [],
            status: "live",
            v30: 2,
            v365: 2,
            dev30: 0,
            merged: false,
            pr: null,
            amp_count: null,
            ss_error: "",
            queried: 0,
            aiCategory: "shell",
            aiAction: "generic-analytic",
            aiEventExclude: ["aboutWorkiva"],
          },
        ],
        counts: { live: 2 },
        total: 2,
        live: 2,
        volume30: 3,
        sources: [],
        prs: [],
        inv_mapped: 0,
        inv_unmapped: 0,
      },
    ],
  };
  const statements: string[] = [];
  const fetchImpl: FetchImpl = async (_input, init) => {
    statements.push(JSON.parse(String(init?.body)).statement as string);
    return Response.json({ data: [] });
  };
  const { dir, db } = await tmpDb();
  try {
    await refreshHomepageData({
      db,
      window: { start: "2026-08-17", end: "2026-08-18" },
      readData: () => data,
      credsFromEnv: () => ({ pat: "tok" }),
      fetchImpl,
      now: () => new Date("2026-08-26T16:00:00Z"),
    });
    const ampDaily = statements.find((sql) => sql.includes("source_event_type"));
    const aiDaily = statements.find((sql) => sql.includes("SILVER_PROD.USER_ANALYTIC.EVENTS"));
    expect(ampDaily).toContain("'About Workiva'");
    expect(ampDaily).toContain("'Shell Generic Analytic'");
    expect(ampDaily).toContain("event_date IN ('2026-08-17','2026-08-18')");
    expect(aiDaily).toContain("(category, action) IN (('shell','generic-analytic'))");
    expect(aiDaily).toContain("IN ('2026-08-17','2026-08-18')");
    expect(statements.length).toBe(2);
  } finally {
    await db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("refreshHomepageData attaches a 30-day daily series at the matching date index", async () => {
  const data: DashboardData = {
    provenance: "t",
    repos: [
      {
        repo: "wdesk_sdk",
        events: [
          {
            name: "General Experience Loading",
            legacy: [],
            status: "missing",
            v30: 0,
            v365: 0,
            dev30: 0,
            merged: false,
            pr: null,
            amp_count: null,
            ss_error: "",
            queried: 0,
            aiCategory: "general",
            aiAction: "experience-loading",
          },
        ],
        counts: { missing: 1 },
        total: 1,
        live: 0,
        volume30: 0,
        sources: [],
        prs: [],
        inv_mapped: 0,
        inv_unmapped: 0,
      },
    ],
  };
  const fetchImpl: FetchImpl = async (_input, init) => {
    const statement = JSON.parse(String(init?.body)).statement as string;
    let rows: string[][];
    if (statement.includes("source_event_type") && statement.includes("TO_CHAR")) {
      rows = [["General Experience Loading", "2026-08-10", "7"]];
    } else if (statement.includes("source_event_type")) {
      rows = [["General Experience Loading", "21"]];
    } else if (statement.includes("TO_CHAR")) {
      rows = [["general", "experience-loading", "", "2026-08-10", "9"]];
    } else {
      rows = [["general", "experience-loading", "", "25"]];
    }
    return Response.json({ data: rows });
  };

  const { dir, db } = await tmpDb();
  try {
    const out = await refreshHomepageData({
      db,
      window,
      readData: () => data,
      credsFromEnv: () => ({ pat: "tok" }),
      fetchImpl,
      now: () => new Date("2026-08-26T16:00:00Z"),
    });

    const refreshed = out.repos[0]!.events[0]!;
    expect(refreshed.series30).toHaveLength(30);
    expect(refreshed.series30?.[15]).toBe(7);
    expect(refreshed.aiSeries30).toHaveLength(30);
    expect(refreshed.aiSeries30?.[15]).toBe(9);
  } finally {
    await db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("refreshHomepageData reports progress and fetches one day batch at a time", async () => {
  const { dir, db } = await tmpDb();
  try {
    const data: DashboardData = {
      provenance: "t",
      repos: [
        {
          repo: "wdesk_sdk",
          events: ["Alpha", "Beta"].map((name) => ({
            name,
            legacy: [],
            status: "missing" as const,
            v30: 0,
            v365: 0,
            dev30: 0,
            merged: false,
            pr: null,
            amp_count: null,
            ss_error: "",
            queried: 0,
          })),
          counts: { missing: 2 },
          total: 2,
          live: 0,
          volume30: 0,
          sources: [],
          prs: [],
          inv_mapped: 0,
          inv_unmapped: 0,
        },
      ],
    };
    await markVolumeDaysFetched(db, "ai", ["2026-08-17", "2026-08-18"], "2026-08-26T00:00:00.000Z");
    await db`INSERT INTO meta (key, value) VALUES ('ai_source', ${AI_SOURCE_VERSION})`;
    const seen: string[] = [];
    let calls = 0;
    await refreshHomepageData({
      db,
      window: { start: "2026-08-17", end: "2026-08-18" },
      readData: () => data,
      daysPerStatement: 1,
      concurrency: 1,
      credsFromEnv: () => ({ pat: "tok" }),
      fetchImpl: async () => {
        calls += 1;
        return Response.json({ data: [] });
      },
      onProgress: (progress) => {
        seen.push(`${progress.completed}/${progress.total} ${progress.message}`);
      },
      now: () => new Date("2026-08-26T16:00:00Z"),
    });
    expect(calls).toBe(2);
    expect(seen).toContain("0/2 Amplitude · 2026-08-17");
    expect(seen).toContain("2/2 Amplitude · 2026-08-18");
  } finally {
    await db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("refreshHomepageData does not mark days fetched when Snowflake fails", async () => {
  const { dir, db } = await tmpDb();
  try {
    const data: DashboardData = {
      provenance: "t",
      repos: [
        {
          repo: "wdesk_sdk",
          events: [
            {
              name: "General Experience Loading",
              legacy: [],
              status: "missing",
              v30: 0,
              v365: 0,
              dev30: 0,
              merged: false,
              pr: null,
              amp_count: null,
              ss_error: "",
              queried: 0,
            },
          ],
          counts: { missing: 1 },
          total: 1,
          live: 0,
          volume30: 0,
          sources: [],
          prs: [],
          inv_mapped: 0,
          inv_unmapped: 0,
        },
      ],
    };
    const window = { start: "2026-08-17", end: "2026-08-18" };
    await expect(
      refreshHomepageData({
        db,
        window,
        readData: () => data,
        credsFromEnv: () => ({ pat: "tok" }),
        fetchImpl: async () => new Response("nope", { status: 500 }),
        now: () => new Date("2026-08-26T16:00:00Z"),
      }),
    ).rejects.toThrow();
    // The source whose statement failed stays unfetched. App Intel has no identities here, so it ran
    // alongside and legitimately completed.
    expect(await missingVolumeDays(db, "amp", window)).toEqual(["2026-08-17", "2026-08-18"]);
  } finally {
    await db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("refreshHomepageData runs Amplitude and App Intel statements at the same time", async () => {
  const { dir, db } = await tmpDb();
  try {
    const event = (name: string, extra: object = {}) => ({
      name,
      legacy: [],
      status: "live" as const,
      v30: 0,
      v365: 0,
      dev30: 0,
      merged: false,
      pr: null,
      amp_count: null,
      ss_error: "",
      queried: 0,
      ...extra,
    });
    const data: DashboardData = {
      provenance: "t",
      repos: [
        {
          repo: "r",
          events: [event("A", { aiCategory: "shell", aiAction: "x" })],
          counts: { live: 1 },
          total: 1,
          live: 1,
          volume30: 0,
          sources: [],
          prs: [],
          inv_mapped: 0,
          inv_unmapped: 0,
        },
      ],
    };
    let inFlight = 0;
    let peak = 0;
    await refreshHomepageData({
      db,
      window: { start: "2026-08-17", end: "2026-08-18" },
      readData: () => data,
      credsFromEnv: () => ({ pat: "tok" }),
      fetchImpl: async () => {
        inFlight += 1;
        peak = Math.max(peak, inFlight);
        await Bun.sleep(20);
        inFlight -= 1;
        return Response.json({ data: [] });
      },
      now: () => new Date("2026-08-26T16:00:00Z"),
    });
    expect(peak).toBe(2);
    expect(await missingVolumeDays(db, "amp", { start: "2026-08-17", end: "2026-08-18" })).toEqual([]);
    expect(await missingVolumeDays(db, "ai", { start: "2026-08-17", end: "2026-08-18" })).toEqual([]);
  } finally {
    await db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("aiHomepageCellsSql groups by the clustered columns and parses dimensions:event only where needed", () => {
  const sql = aiHomepageCellsSql(
    [
      { aiCategory: "home", aiAction: "file-open" },
      { aiCategory: "shell", aiAction: "generic-analytic", aiEvent: "aboutWorkiva" },
    ],
    ["2026-08-17", "2026-08-18"],
  );
  expect(sql).toContain("FROM SILVER_PROD.USER_ANALYTIC.EVENTS");
  expect(sql).toContain("event_date IN ('2026-08-17','2026-08-18')");
  expect(sql).not.toContain("TRY_TO_TIMESTAMP");
  const [plain, named] = sql.split("UNION ALL");
  expect(plain).toContain("category NOT IN ('shell')");
  expect(plain).not.toContain("dimensions:event");
  expect(plain).not.toContain("(category, action) IN");
  expect(named).toContain("category IN ('shell')");
  expect(named).toContain("(category, action) IN (('shell','generic-analytic'))");
  expect(named).toContain("dimensions:event::VARCHAR AS ev");
});

test("aiHomepageCellsSql is a single statement without event parsing when no identity needs events", () => {
  const sql = aiHomepageCellsSql([{ aiCategory: "home", aiAction: "file-open" }], ["2026-08-17"]);
  expect(sql).not.toContain("UNION ALL");
  expect(sql).not.toContain("dimensions:event");
  expect(sql).not.toContain("NOT IN");
});
