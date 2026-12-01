export function ampAiDiffPct(amp: number, ai: number | null | undefined): number | null {
  if (ai == null || amp === 0) return null;
  return Math.round((100 * (amp - ai)) / amp);
}

export function diffTone(diff: number | null, tolerance: number): "within" | "outside" | null {
  if (diff == null) return null;
  return Math.abs(diff) <= tolerance ? "within" : "outside";
}

export const DIFF_INK = {
  within: "var(--st-good-ink)",
  outside: "var(--st-critical-ink)",
} as const;
