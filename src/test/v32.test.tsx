import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { V32Preview } from "@/components/v32/v32-preview";
import { __resetV32Cache, createLiveV32Source, fetchAllPages, V32DataError, type V32Dataset, type V32Source, type MetricRow } from "@/lib/v32-api";
import { V32_FINGERPRINT, V32_PAGE_SIZE } from "@/lib/v32-config";
import { buildV32Result, refNumber, type V32Snapshot } from "@/lib/v32-model";
import { buildApiTables, createMockFetch } from "./v32-mock-api";

const KEY = "sb_publishable_test_only";
const ALL = { single: true, noncomp: true, repeat: true };
const SELECTIONS = ["1", "2", "3", "12", "13", "23", "123"].map((s) => ({ single: s.includes("1"), noncomp: s.includes("2"), repeat: s.includes("3") }));
const THESS = "Δήμος Θεσσαλονίκης";

let data: V32Dataset;
let metrics: MetricRow[];
const sig = () => new AbortController().signal;
const snap = (over: Partial<V32Snapshot> = {}): V32Snapshot => ({
  id: 1, municipality: THESS, period: 3, scenario: "corrected_eligible_proxy", view: "historical_2026_03_31", selection: ALL, ...over,
});

beforeEach(async () => {
  __resetV32Cache();
  if (!data) {
    const src = createLiveV32Source(KEY, createMockFetch().fetch);
    metrics = await src.loadMetrics(sig());
    data = await src.loadDataset(sig());
    __resetV32Cache();
  }
}, 60_000);

describe("v3.2 pagination against API-shaped responses", () => {
  it("fetches every page in stable order with apikey only, no Bearer", async () => {
    const m = createMockFetch();
    const rows = await fetchAllPages("records", KEY, sig(), m.fetch);
    expect(rows).toHaveLength(9130);
    expect(m.log.urls).toHaveLength(Math.ceil(9130 / V32_PAGE_SIZE));
    m.log.urls.forEach((u, i) => {
      expect(u).toContain(`offset=${i * V32_PAGE_SIZE}`);
      expect(u).toContain("order=adam_contract.asc");
    });
    expect(m.log.headers[0]).toMatchObject({ apikey: KEY });
    expect(m.log.headers[0]).not.toHaveProperty("Authorization");
  });

  it("fails closed on a short page", async () => {
    const m = createMockFetch(undefined, undefined, (_v, off, p) => (off === 1000 ? p.slice(1) : p));
    await expect(fetchAllPages("records", KEY, sig(), m.fetch)).rejects.toThrow(V32DataError);
  });

  it("fails closed when the total row count differs from the audited fingerprint", async () => {
    const t = buildApiTables();
    t["khmdhs_v32_metrics"] = t["khmdhs_v32_metrics"]!.slice(1);
    await expect(fetchAllPages("metrics", KEY, sig(), createMockFetch(t).fetch)).rejects.toThrow(/684/);
  });
});

describe("v3.2 results reproduce the audited reference (Thessaloniki, eligible proxy, I1+I2+I3)", () => {
  const cases = [
    { period: 3 as const, n: 46, i1: [1, 6], i2: [28, 45], i3: [3, 46], b: 28.470209339774556, cov: [6, 17] },
    { period: 6 as const, n: 168, i1: [14, 41], i2: [111, 163], i3: [11, 168], b: 36.26404000674538 },
    { period: 12 as const, n: 325, i1: [28, 82], i2: [226, 319], i3: [12, 325], b: 36.22834804668278 },
  ];
  for (const c of cases)
    it(`${c.period} months`, () => {
      const r = buildV32Result(data, metrics, snap({ period: c.period }));
      expect(r.reference.mismatches).toEqual([]);
      expect(r.reference.ok).toBe(true);
      expect(r.analysis.totalContracts).toBe(c.n);
      expect([r.analysis.singleBid.num, r.analysis.singleBid.den]).toEqual(c.i1);
      expect([r.analysis.nonCompetitive.num, r.analysis.nonCompetitive.den]).toEqual(c.i2);
      expect([r.raw.i3_num, r.raw.i3_den]).toEqual(c.i3);
      expect(Math.abs((r.score.value ?? NaN) - c.b)).toBeLessThanOrEqual(1e-9);
      if (c.cov) expect([r.coverage.i1.num, r.coverage.i1.den]).toEqual(c.cov);
    });

  it("Thessaloniki 12 months, corrected without proxy, matches the mandatory reference", () => {
    const r = buildV32Result(data, metrics, snap({ period: 12, scenario: "corrected_no_proxy" }));
    expect(r.reference.mismatches).toEqual([]);
    expect(r.analysis.totalContracts).toBe(325);
    expect([r.analysis.singleBid.num, r.analysis.singleBid.den]).toEqual([28, 78]);
    expect([r.analysis.nonCompetitive.num, r.analysis.nonCompetitive.den]).toEqual([226, 319]);
    expect([r.raw.i3_num, r.raw.i3_den]).toEqual([12, 325]);
    expect(Math.abs((r.score.value ?? NaN) - 36.812046191356536)).toBeLessThanOrEqual(1e-9);
  });

  it("every selection of every scenario/view agrees with the reference rows for Thessaloniki", () => {
    for (const scenario of ["original_v3", "corrected_no_proxy", "corrected_eligible_proxy"] as const)
      for (const view of ["historical_2026_03_31", "corrected_review_2026_10_23"] as const)
        for (const period of [3, 6, 12] as const)
          for (const selection of SELECTIONS) {
            const r = buildV32Result(data, metrics, snap({ scenario, view, period, selection }));
            expect(r.reference.mismatches, `${scenario}/${view}/${period}`).toEqual([]);
          }
  });
});

describe("v3.2 reference comparison never passes through NaN or missing fields", () => {
  const withRef = (patch: (m: MetricRow) => void) =>
    metrics.map((m) => {
      const c = { ...m };
      if (m["municipality"] === THESS && Number(m["months"]) === 3 && m["scenario"] === "corrected_eligible_proxy" && m["view"] === "historical_2026_03_31") patch(c);
      return c;
    });

  it("missing included_value_sum_not_spend is a mismatch", () => {
    const r = buildV32Result(data, withRef((m) => delete m["included_value_sum_not_spend"]), snap());
    expect(r.reference.mismatches).toContain("included_value_sum_not_spend");
    expect(r.reference.ok).toBe(false);
  });
  it("non-numeric reference values are mismatches", () => {
    const r = buildV32Result(data, withRef((m) => { m["included_value_sum_not_spend"] = "abc"; m["n"] = "x"; m["B_123"] = "NaN"; }), snap());
    expect(r.reference.mismatches).toEqual(expect.arrayContaining(["included_value_sum_not_spend", "n", "B_123"]));
  });
  it("a null n is a mismatch, a null B only matches a null score", () => {
    expect(buildV32Result(data, withRef((m) => { m["n"] = null; }), snap()).reference.mismatches).toContain("n");
    expect(buildV32Result(data, withRef((m) => { m["B_123"] = null; }), snap()).reference.mismatches).toContain("B_123");
  });
  it("top_contractor_keys is absent from the API rows and not required", () => {
    expect(metrics[0]).not.toHaveProperty("top_contractor_keys");
    expect(buildV32Result(data, metrics, snap()).reference.ok).toBe(true);
  });
  it("refNumber parses strictly", () => {
    expect(refNumber(3)).toBe(3);
    expect(refNumber("2.5")).toBe(2.5);
    expect(refNumber(null)).toBeNull();
    expect(refNumber(undefined)).toBeUndefined();
    expect(refNumber(NaN)).toBeUndefined();
    expect(refNumber("1,5")).toBeUndefined();
  });
});

describe("v3.2 raw vs effective fields", () => {
  it("proxy contracts keep raw bids and the raw overlay analysis_date", () => {
    const r = buildV32Result(data, metrics, snap({ period: 12 }));
    expect(r.groups.proxies.length).toBe(r.raw.proxy_n);
    expect(r.raw.proxy_n).toBeGreaterThan(0);
    const overlay = new Map(data.records.map((x) => [x.adam_contract, x]));
    for (const c of r.groups.proxies) {
      const o = overlay.get(c.adam)!;
      expect(c.rawBids).toBe("");
      expect(c.record).toBe(o);
      expect(c.record.bids_submitted).toBe("");
      expect(c.effectiveBids).toBe(Number(o.v32_proxy_bids));
      expect(c.rawAnalysisDate).toBe(o.analysis_date);
    }
    for (const c of r.contracts) {
      expect(c.rawAnalysisDate).toBe(overlay.get(c.adam)!.analysis_date);
      expect(c.displayDate).toBe(overlay.get(c.adam)!.v3_date);
    }
    // the raw analysis_date (Excel serial) differs from the ISO effective date
    expect(r.contracts.some((c) => c.rawAnalysisDate !== c.displayDate)).toBe(true);
  });

  it("without proxy scenario no contract uses a proxy", () => {
    const r = buildV32Result(data, metrics, snap({ scenario: "corrected_no_proxy", period: 12 }));
    expect(r.groups.proxies).toHaveLength(0);
    expect(r.contracts.every((c) => c.bidSource === "raw")).toBe(true);
  });
});

function controllableSource() {
  const pending: { resolve: (d: V32Dataset) => void }[] = [];
  const src: V32Source = {
    mode: "mock",
    loadMetrics: async () => metrics,
    loadDataset: () => new Promise<V32Dataset>((resolve) => pending.push({ resolve })),
  };
  return { src, pending };
}

describe("v3.2 screen with simulated API responses", () => {
  it("shows the not-configured state without fetching when no key", () => {
    render(<V32Preview source={null} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Η δοκιμαστική σύνδεση δεν έχει ρυθμιστεί");
  });

  it("renders the submitted snapshot; later control changes do not alter it", async () => {
    const src = createLiveV32Source(KEY, createMockFetch().fetch);
    render(<V32Preview source={src} />);
    await screen.findByRole("option", { name: THESS });
    fireEvent.change(screen.getByLabelText("Σενάριο"), { target: { value: "corrected_eligible_proxy" } });
    fireEvent.click(screen.getByRole("button", { name: "3 μήνες" }));
    fireEvent.click(screen.getByRole("button", { name: "Εκτέλεση" }));
    const i1 = await screen.findByTestId("i1", {}, { timeout: 30_000 });
    expect(i1).toHaveTextContent("1/6");
    expect(screen.getByTestId("i2")).toHaveTextContent("28/45");
    expect(screen.getByTestId("i3")).toHaveTextContent("3/46");
    expect(screen.getByTestId("aggregate-score")).toHaveAttribute("data-exact", "28.470209339774556");
    // change controls without submitting: shown result stays the snapshot
    fireEvent.click(screen.getByRole("button", { name: "12 μήνες" }));
    fireEvent.click(screen.getByLabelText("Ι1 · Μία μόνο προσφορά"));
    expect(screen.getByTestId("i1")).toHaveTextContent("1/6");
    expect(within(screen.getByTestId("snapshot")).getByText(/3 μήνες/)).toBeInTheDocument();
  }, 60_000);

  it("disables execution when no indicator is selected", async () => {
    render(<V32Preview source={controllableSource().src} />);
    for (const l of ["Ι1 · Μία μόνο προσφορά", "Ι2 · Μη ανταγωνιστική διαδικασία", "Ι3 – Συγκέντρωση αναθέσεων στον συχνότερο ανάδοχο"]) fireEvent.click(screen.getByLabelText(l));
    expect(screen.getByRole("button", { name: "Εκτέλεση" })).toBeDisabled();
  });

  it("ignores a stale reply after the data source changes", async () => {
    const old = controllableSource();
    const next = controllableSource();
    const { rerender } = render(<V32Preview source={old.src} />);
    await screen.findByRole("option", { name: THESS });
    fireEvent.change(screen.getByLabelText("Σενάριο"), { target: { value: "corrected_eligible_proxy" } });
    fireEvent.click(screen.getByRole("button", { name: "Εκτέλεση" }));
    await waitFor(() => expect(old.pending).toHaveLength(1));
    expect(screen.getByRole("button", { name: /Εκτέλεση/ })).toBeDisabled();
    rerender(<V32Preview source={next.src} />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Εκτέλεση" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "3 μήνες" }));
    fireEvent.click(screen.getByRole("button", { name: "Εκτέλεση" }));
    await waitFor(() => expect(next.pending).toHaveLength(1));
    await act(async () => next.pending[0]!.resolve(data));
    expect(await screen.findByTestId("i1")).toHaveTextContent("1/6");
    await act(async () => old.pending[0]!.resolve(data));
    expect(screen.getByTestId("i1")).toHaveTextContent("1/6");
    expect(screen.getByTestId("snapshot")).toHaveTextContent("3 μήνες");
  }, 60_000);

  it("paginates the contractor table", async () => {
    const r = buildV32Result(data, metrics, snap({ period: 12 }));
    expect(r.contractors.length).toBeGreaterThan(15);
    const { src, pending } = controllableSource();
    render(<V32Preview source={src} />);
    await screen.findByRole("option", { name: THESS });
    fireEvent.change(screen.getByLabelText("Σενάριο"), { target: { value: "corrected_eligible_proxy" } });
    fireEvent.click(screen.getByRole("button", { name: "Εκτέλεση" }));
    await waitFor(() => expect(pending).toHaveLength(1));
    await act(async () => pending[0]!.resolve(data));
    const pager = await screen.findByLabelText("Σελίδα αναδόχων");
    const pages = Math.ceil(r.contractors.length / 15);
    expect(pager).toHaveTextContent(`1 / ${pages}`);
    fireEvent.click(screen.getAllByRole("button", { name: "Επόμενη ›" })[0]!);
    expect(screen.getByLabelText("Σελίδα αναδόχων")).toHaveTextContent(`2 / ${pages}`);
    expect(screen.getByText(r.contractors[15]!.names[0] || "Χωρίς όνομα")).toBeInTheDocument();
  }, 60_000);

  it("keeps exclusions behind a toggle and shows no internal provenance or diagnostic lines", async () => {
    const { src, pending } = controllableSource();
    render(<V32Preview source={src} />);
    await screen.findByRole("option", { name: THESS });
    fireEvent.click(screen.getByRole("button", { name: "Εκτέλεση" }));
    await waitFor(() => expect(pending).toHaveLength(1));
    await act(async () => pending[0]!.resolve(data));
    await screen.findByTestId("i1");
    // removed from the main page
    expect(screen.queryByText(/Σχετικές πράξεις ανά αρχική σύμβαση/)).not.toBeInTheDocument();
    expect(screen.queryByText("Προέλευση")).not.toBeInTheDocument();
    expect(screen.queryByText(/Συμφωνία με όλους τους δείκτες αναφοράς/)).not.toBeInTheDocument();
    expect(screen.queryByText(/KHMDHS_manual_review/)).not.toBeInTheDocument();
    // exclusions behind a toggle: only ADAM, act type, plain reason
    fireEvent.click(screen.getByText(/Προβολή εξαιρέσεων/));
    expect(screen.getByText("26SYMV018496250")).toBeInTheDocument();
    expect(screen.getAllByText("Εκτελεστική σύμβαση").length).toBeGreaterThan(0);
    expect(screen.getByText(/Παράταση 1ης επιμέρους Νέας Παραλίας/)).toBeInTheDocument();
    expect(screen.queryByText(/απόσπασμα χρήστη/)).not.toBeInTheDocument();
    // temporal view under advanced options, historical stays the default
    const viewSelect = screen.getByLabelText("Χρονική όψη");
    expect(viewSelect).toHaveValue("historical_2026_03_31");
    expect(viewSelect.closest("details")).not.toBeNull();
  }, 60_000);

  it("drill-down for proxies shows raw and effective bids separately", async () => {
    const { src, pending } = controllableSource();
    render(<V32Preview source={src} />);
    await screen.findByRole("option", { name: THESS });
    fireEvent.change(screen.getByLabelText("Σενάριο"), { target: { value: "corrected_eligible_proxy" } });
    fireEvent.click(screen.getByRole("button", { name: "Εκτέλεση" }));
    await waitFor(() => expect(pending).toHaveLength(1));
    await act(async () => pending[0]!.resolve(data));
    fireEvent.click(await screen.findByRole("button", { name: /^Με εναλλακτική τιμή προσφορών \(/ }));
    const dlg = await screen.findByRole("dialog");
    expect(dlg).toHaveTextContent("Υποβληθείσες");
    expect(dlg).toHaveTextContent("Εναλλακτική τιμή");
  }, 60_000);
});

it("fingerprint constants match the fixture", () => {
  expect(data.records).toHaveLength(V32_FINGERPRINT.records);
  expect(metrics).toHaveLength(V32_FINGERPRINT.metrics);
});
