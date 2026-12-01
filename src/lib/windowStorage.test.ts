import { expect, test } from "bun:test";
import { readStoredWindow, WINDOW_STORAGE_KEY, writeStoredWindow } from "./windowStorage";

function memory(initial: Record<string, string> = {}) {
  const data = { ...initial };
  return {
    data,
    getItem: (k: string) => data[k] ?? null,
    setItem: (k: string, v: string) => {
      data[k] = v;
    },
  };
}

test("a written window reads back", () => {
  const store = memory();
  expect(readStoredWindow(store)).toBeNull();
  writeStoredWindow({ start: "2026-08-01", end: "2026-08-30" }, store);
  expect(readStoredWindow(store)).toEqual({ start: "2026-08-01", end: "2026-08-30" });
});

test("garbage or an invalid window is ignored", () => {
  expect(readStoredWindow(memory({ [WINDOW_STORAGE_KEY]: "not json" }))).toBeNull();
  expect(readStoredWindow(memory({ [WINDOW_STORAGE_KEY]: '{"start":"2026-09-01","end":"2026-08-01"}' }))).toBeNull();
});

test("missing or throwing storage never throws", () => {
  expect(readStoredWindow(null)).toBeNull();
  expect(() => writeStoredWindow({ start: "2026-08-01", end: "2026-08-02" }, null)).not.toThrow();
  const broken = {
    getItem: () => {
      throw new Error("blocked");
    },
    setItem: () => {
      throw new Error("blocked");
    },
  };
  expect(readStoredWindow(broken)).toBeNull();
  expect(() => writeStoredWindow({ start: "2026-08-01", end: "2026-08-02" }, broken)).not.toThrow();
});
