import { describe, expect, it } from "vitest";
import { buildContractorDetails, cpvGroupKey, sortContractors } from "./v32-contractor-details";

describe("descriptive contractor analysis", () => {
  const contracts = [
    { adam: "A", cpvCodes: "45000000-7 | 45210000-2" },
    { adam: "B", cpvCodes: "45000000-7 | 30000000-9" },
    { adam: "C", cpvCodes: "" },
    { adam: "D", cpvCodes: "30000000-9" },
    { adam: "E", cpvCodes: "30000000-9" },
  ];
  const contractors = [
    { key: "a", contracts: ["A", "B", "C", "A"] },
    { key: "b", contracts: ["A", "D"] },
    { key: "c", contracts: ["E"] },
  ];
  const row = (adam_contract: string, contractor_key: string, allocatable_value_without_vat: string) =>
    ({ adam_contract, contractor_key, allocatable_value_without_vat });
  const rows = [
    row("A", "a", "100"), row("A", "a", "100"), row("B", "a", "0"), row("C", "a", ""),
    row("A", "b", "50"), row("D", "b", "25"), row("D", "b", "30"), row("E", "c", ""),
    row("OUTSIDE", "a", "999"), row("B", "", "888"),
  ];
  it("counts unique contracts; preserves known zero, unknown, and separate allocations", () => {
    const d = buildContractorDetails(contracts, contractors, rows);
    expect(d.totalPairs).toBe(6);
    expect(d.knownPairs).toBe(3);
    expect(d.totalKnown).toBe(150);
    expect(d.byKey.get("a")).toMatchObject({ count: 3, known: 2, total: 100, average: 50, ambiguous: 0 });
    expect(d.byKey.get("a")!.share).toBeCloseTo(200 / 3);
    expect(d.byKey.get("b")).toMatchObject({ count: 2, known: 1, total: 50, average: 50, ambiguous: 1 });
    expect(d.byKey.get("c")).toMatchObject({ count: 1, known: 0, total: null, average: null, share: null });
    expect(d.byKey.get("a")!.groups).toEqual([
      expect.objectContaining({ key: "45", count: 1, known: 1, value: 100 }),
      expect.objectContaining({ key: "multiple", count: 1, known: 1, value: 0 }),
      expect.objectContaining({ key: "unknown", count: 1, known: 0, value: null }),
    ]);
    for (const x of d.byKey.values()) {
      expect(x.groups.reduce((n, g) => n + g.count, 0)).toBe(x.count);
      expect(x.groups.reduce((n, g) => n + g.known, 0)).toBe(x.known);
      expect(x.groups.reduce((n, g) => n + (g.value ?? 0), 0)).toBe(x.total ?? 0);
    }
  });
  it("does not compute a percentage against a zero denominator", () => {
    const d = buildContractorDetails([contracts[0]!], [{key:"a",contracts:["A"]}], [row("A","a","0")]);
    expect(d.byKey.get("a")).toMatchObject({ total:0, average:0, share:null });
  });
  it("handles mixed known/unknown repeated allocations conservatively", () => {
    const d = buildContractorDetails([contracts[0]!], [{key:"a",contracts:["A"]}], [row("A","a","100"),row("A","a","")]);
    expect(d.byKey.get("a")).toMatchObject({total:null, known:0, ambiguous:1});
  });
  it("recognizes CPV divisions and separates different divisions", () => {
    expect(cpvGroupKey("45000000-7 | 45210000-2")).toBe("45");
    expect(cpvGroupKey("03000000-1,45000000-7")).toBe("multiple");
    expect(cpvGroupKey("invalid")).toBe("unknown");
    expect(cpvGroupKey("03000000")).toBe("03");
  });
  it("sorts the entire list, keeps null last in both directions and preserves input", () => {
    const d = buildContractorDetails(contracts, contractors, rows);
    const list = [{key:"c",count:1},{key:"a",count:3},{key:"b",count:2}];
    expect(sortContractors(list,d.byKey,"total","asc").map(x=>x.key)).toEqual(["b","a","c"]);
    expect(sortContractors(list,d.byKey,"total","desc").map(x=>x.key)).toEqual(["a","b","c"]);
    expect(sortContractors(list,d.byKey,"count","desc").map(x=>x.key)).toEqual(["a","b","c"]);
    expect(sortContractors(list,d.byKey,"default","desc")).toEqual(list);
    expect(list.map(x=>x.key)).toEqual(["c","a","b"]);
  });
});
