import { describe, expect, it } from "vitest";
import { computeIndicatorScore, hasSelectedIndicator } from "@/lib/indicator-score";
import type { Analysis } from "@/lib/procurement";

const all = { single: true, noncomp: true, repeat: true };
const input: Pick<Analysis, "totalContracts" | "singleBid" | "nonCompetitive" | "contractors"> = {
  totalContracts: 423,
  singleBid: { num: 45, den: 145, notComputable: 242, outOfScope: 36 },
  nonCompetitive: { num: 242, den: 417, unknown: 6 },
  contractors: [
    { key: "A", name: "Same name", vat: null, contracts: [], count: 14, share: 14 / 423, value: 999999, valueShare: null },
    { key: "B", name: "Same name", vat: null, contracts: [], count: 17, share: 17 / 423, value: null, valueShare: null },
  ],
};

describe("Experimental indicator score v1.4", () => {
  it("uses 45/145 for I1", () => {
    expect(computeIndicatorScore(input, all).indicators[0]?.value).toBeCloseTo(31.0344827586, 8);
  });
  it("uses 242/417 for I2, excluding the six unknowns", () => {
    expect(computeIndicatorScore(input, all).indicators[1]?.value).toBeCloseTo(58.0335731415, 8);
  });
  it("uses max distinct contractor count 17/423, not names or monetary values", () => {
    expect(computeIndicatorScore(input, all).indicators[2]?.value).toBeCloseTo(4.0189125296, 8);
  });
  it("averages all three equally for Thessaloniki 12m", () => {
    const score = computeIndicatorScore(input, all);
    expect(score.value).toBeCloseTo(31.0289894766, 8);
    expect(score.indicators.map((i) => i.weight)).toEqual([100 / 3, 100 / 3, 100 / 3]);
  });
  it("averages only I1 and I2 with 50% each", () => {
    const score = computeIndicatorScore(input, { ...all, repeat: false });
    expect(score.value).toBeCloseTo(44.5340279501, 8);
    expect(score.indicators.map((i) => i.weight)).toEqual([50, 50]);
  });
  it("uses only I3 with weight 100%", () => {
    const score = computeIndicatorScore(input, { single: false, noncomp: false, repeat: true });
    expect(score.value).toBeCloseTo(4.0189125296, 8);
    expect(score.indicators[0]?.weight).toBe(100);
  });
  it("a selected zero I1 denominator invalidates the aggregate instead of substituting zero", () => {
    const score = computeIndicatorScore({ ...input, singleBid: { ...input.singleBid, num: 0, den: 0 } }, all);
    expect(score.value).toBeNull();
    expect(score.indicators[0]?.value).toBeNull();
    expect(score.missing).toHaveLength(1);
  });
  it("does not use an unselected missing I1", () => {
    const score = computeIndicatorScore({ ...input, singleBid: { ...input.singleBid, den: 0 } }, { single: false, noncomp: true, repeat: false });
    expect(score.value).toBeCloseTo(58.0335731415, 8);
  });
  it("a selected zero I2 denominator invalidates the aggregate", () => {
    expect(computeIndicatorScore({ ...input, nonCompetitive: { num: 0, den: 0, unknown: 423 } }, all).value).toBeNull();
  });
  it("no recognizable contractors makes selected I3 unavailable", () => {
    expect(computeIndicatorScore({ ...input, contractors: [] }, all).value).toBeNull();
  });
  it("no contracts makes selected I3 unavailable", () => {
    expect(computeIndicatorScore({ ...input, totalContracts: 0 }, all).value).toBeNull();
  });
  it("requires at least one selected indicator", () => {
    const none = { single: false, noncomp: false, repeat: false };
    expect(hasSelectedIndicator(none)).toBe(false);
    expect(hasSelectedIndicator(all)).toBe(true);
    expect(computeIndicatorScore(input, none).value).toBeNull();
  });
  it("small sample is diagnostic for n=1..9, does not exclude, and stops at n=10", () => {
    for (const den of [1, 9, 10]) {
      const score = computeIndicatorScore({ ...input, singleBid: { ...input.singleBid, num: 1, den } }, { single: true, noncomp: false, repeat: false });
      expect(score.smallSample).toBe(den < 10 ? den : null);
      expect(score.value).toBeCloseTo(100 / den);
    }
  });
  it("unknown coverage is diagnostic only above 20%, without affecting I2", () => {
    for (const unknown of [20, 21]) {
      const score = computeIndicatorScore({ ...input, totalContracts: 100, nonCompetitive: { num: 20, den: 79, unknown } }, { single: false, noncomp: true, repeat: false });
      expect(score.limitedCoverage).toEqual(unknown > 20 ? { count: 21, percent: 21 } : null);
      expect(score.value).toBeCloseTo(100 * 20 / 79);
    }
  });
  it("diagnostics do not appear for unselected indicators", () => {
    const score = computeIndicatorScore({ ...input, singleBid: { ...input.singleBid, den: 1 }, nonCompetitive: { ...input.nonCompetitive, unknown: 423 } }, { single: false, noncomp: false, repeat: true });
    expect(score.smallSample).toBeNull();
    expect(score.limitedCoverage).toBeNull();
  });
});