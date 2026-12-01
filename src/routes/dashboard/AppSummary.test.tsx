import { expect, test } from "bun:test";
import { ampAiDiffPct, diffTone } from "./AppSummary";

test("diffTone is green at or inside the tolerance and red outside it", () => {
  expect(diffTone(0, 1)).toBe("within");
  expect(diffTone(-10, 10)).toBe("within");
  expect(diffTone(10, 10)).toBe("within");
  expect(diffTone(-11, 10)).toBe("outside");
  expect(diffTone(null, 5)).toBeNull();
});

test("ampAiDiffPct is (Amplitude - App Intel) / Amplitude as a whole percent", () => {
  expect(ampAiDiffPct(1600, 1600)).toBe(0);
  expect(ampAiDiffPct(112000, 167000)).toBe(-49);
  expect(ampAiDiffPct(167000, 112000)).toBe(33);
  expect(ampAiDiffPct(0, 100)).toBeNull();
  expect(ampAiDiffPct(1000, null)).toBeNull();
  expect(ampAiDiffPct(1000, 0)).toBe(100);
});
