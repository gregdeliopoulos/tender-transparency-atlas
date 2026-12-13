import { buildContractorDetails } from "./v32-contractor-details";
import { analyzeV32, type Period, type Row, type Scenario, type View } from "./procurement-v32";
import { computeIndicatorScore, type IndicatorSelection } from "./indicator-score-v32";
import { metricKey, type MetricRow, type V32Dataset } from "./v32-api";

export interface V32Snapshot {
  id: number;
  municipality: string;
  period: Period;
  scenario: Scenario;
  view: View;
  selection: IndicatorSelection;
}

export const PERIOD_START: Record<Period, string> = { 3: "2026-01-01", 6: "2025-10-01", 12: "2025-04-01" };
export const PERIOD_END = "2026-03-31";

export interface V32Contract {
  adam: string;
  title: string;
  displayDate: string; // ISO v3_date
  rawAnalysisDate: string; // raw overlay analysis_date (Excel serial)
  procedureName: string;
  competitionClass: string;
  rawBids: string; // raw bids_submitted, never replaced
  effectiveBids: number | null;
  bidSource: "raw" | "conditional_api_proxy";
  proxyBids: string;
  proxySource: string;
  proxyKind: string;
  effectiveSingleBid: string;
  cpvCodes: string;
  cpvDescriptions: string;
  contractValue: number | null;
  decision: string;
  category: string;
  reason: string;
  reviewStatus: string;
  evidence: string;
  source: string;
  cancellation: string;
  kind: string;
  root: string;
  record: Row;
  raw: Row | null;
}

export interface V32ContractorStat {
  key: string;
  names: string[];
  vats: string[];
  count: number;
  rawRows: number;
  contracts: string[];
  allocatable: number | null;
  allocatableKnownRows: number;
}

const num = (s: string | undefined) => {
  if (s == null || !s.trim()) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};

const rawIndex = new WeakMap<Row[], Map<string, Row>>();
function rawByAdam(rows: Row[]) {
  let m = rawIndex.get(rows);
  if (!m) {
    m = new Map(rows.map((r) => [r.adam_contract, r]));
    rawIndex.set(rows, m);
  }
  return m;
}

export interface V32Effective { effective_bids: number | null; effective_bid_source: string; effective_single_bid: string }

/** `r` must be the ORIGINAL overlay record (raw analysis_date intact); effective fields come only from `eff`. */
export function toV32Contract(r: Row, raw: Row | null, view: View, eff?: V32Effective): V32Contract {
  return {
    adam: r.adam_contract,
    title: raw?.title || r.title || "",
    displayDate: r.v3_date,
    rawAnalysisDate: r.analysis_date,
    procedureName: raw?.procedure_name ?? "",
    competitionClass: r.procedure_competition_class,
    rawBids: r.bids_submitted,
    effectiveBids: eff ? eff.effective_bids : null,
    bidSource: eff?.effective_bid_source === "conditional_api_proxy" ? "conditional_api_proxy" : "raw",
    proxyBids: r.v32_proxy_bids,
    proxySource: r.v32_proxy_source,
    proxyKind: r.v32_proxy_kind,
    effectiveSingleBid: eff?.effective_single_bid ?? "",
    cpvCodes: raw?.cpv_codes ?? "",
    cpvDescriptions: raw?.cpv_descriptions ?? "",
    contractValue: num(r.v3_initial_value),
    decision: r.v32_decision,
    category: r.v32_category,
    reason: r.v32_reason,
    reviewStatus: r.v32_review_status,
    evidence: [r.v32_evidence_tier, r.v32_evidence_pages].filter(Boolean).join(" · "),
    source: [r.v32_source, r.v32_source_section && `ενότητα ${r.v32_source_section}`].filter(Boolean).join(" · "),
    cancellation: view === "historical_2026_03_31" ? r.v32_historical_cancellation : r.v32_corrected_cancellation,
    kind: r.v3_kind,
    root: r.v3_root,
    record: r,
    raw,
  };
}

/** Strict reference parse: null/"" → null (explicit empty); non-finite or non-numeric → undefined (always a mismatch). */
export function refNumber(v: unknown): number | null | undefined {
  if (v === null || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : undefined;
  if (typeof v === "string" && /^\s*-?\d+(\.\d+)?([eE][-+]?\d+)?\s*$/.test(v)) return Number(v);
  return undefined;
}

const REF_FIELDS = [
  "n", "i1_num", "i1_den", "i1_uncomputable", "i1_out_of_scope", "i2_num", "i2_den", "i2_unknown",
  "i3_num", "i3_den", "contractor_missing", "i1_coverage_den", "pending_manual_n", "proxy_n",
] as const;

export function selectionCode(s: IndicatorSelection) {
  return `${s.single ? "1" : ""}${s.noncomp ? "2" : ""}${s.repeat ? "3" : ""}`;
}

export function buildV32Result(data: V32Dataset, metrics: MetricRow[], snap: V32Snapshot) {
  const x = analyzeV32(data.records, data.contractors, snap.municipality, snap.period, snap.scenario, snap.view);
  const a = x.analysis;
  const score = computeIndicatorScore(a, snap.selection);
  const raws = rawByAdam(data.contracts);
  const overlay = rawByAdam(data.records);
  const contracts = x.contracts.map((e) => {
    const orig = overlay.get(e.adam_contract);
    if (!orig) throw new Error("Λείπει η αρχική εγγραφή overlay");
    const eff: V32Effective = { effective_bids: e.effective_bids, effective_bid_source: e.effective_bid_source, effective_single_bid: e.effective_single_bid };
    return toV32Contract(orig, raws.get(e.adam_contract) ?? null, snap.view, eff);
  });
  const ids = new Set(contracts.map((c) => c.adam));
  const start = PERIOD_START[snap.period];
  const inWindow = (r: Row) => r.municipality === snap.municipality && r.v3_date >= start && r.v3_date <= PERIOD_END;

  // Contractors: same population (ADAM intersection), trimmed key, distinct ADAM per key.
  const groups = new Map<string, { names: Set<string>; vats: Set<string>; set: Set<string>; rows: number; sum: number; known: number }>();
  let allocSum = 0, allocKnown = 0, contractorRows = 0, blankKeyRows = 0;
  for (const c of data.contractors) {
    if (!ids.has(c.adam_contract)) continue;
    contractorRows++;
    const v = num(c.allocatable_value_without_vat);
    if (v !== null) { allocSum += v; allocKnown++; }
    const key = c.contractor_key.trim();
    if (!key) { blankKeyRows++; continue; }
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { names: new Set(), vats: new Set(), set: new Set(), rows: 0, sum: 0, known: 0 }));
    if (c.contractor_name) g.names.add(c.contractor_name);
    if (c.contractor_vat) g.vats.add(c.contractor_vat);
    g.set.add(c.adam_contract);
    g.rows++;
    if (v !== null) { g.sum += v; g.known++; }
  }
  const contractors: V32ContractorStat[] = a.contractors.map((s) => {
    const g = groups.get(s.key)!;
    if (!g || g.set.size !== s.count) throw new Error("Ασυνέπεια αναδόχων με την ανάλυση");
    return {
      key: s.key, names: [...g.names].sort(), vats: [...g.vats].sort(), count: s.count, rawRows: g.rows,
      contracts: s.contracts, allocatable: g.known ? g.sum : null, allocatableKnownRows: g.known,
    };
  });

  const byClass = (cls: string) => contracts.filter((c) => c.competitionClass === cls);
  const competitive = byClass("Ανταγωνιστική");
  const groupsOut = {
    all: contracts,
    i1Num: contracts.filter((c) => c.effectiveSingleBid === "Ναι"),
    i1Den: competitive.filter((c) => c.effectiveBids !== null),
    i1NonComputable: competitive.filter((c) => c.effectiveBids === null),
    i1OutOfScope: byClass("Μη ανταγωνιστική"),
    i2Num: byClass("Μη ανταγωνιστική"),
    i2Unknown: contracts.filter((c) => c.competitionClass !== "Ανταγωνιστική" && c.competitionClass !== "Μη ανταγωνιστική"),
    proxies: contracts.filter((c) => c.bidSource === "conditional_api_proxy"),
    pending: contracts.filter((c) => c.decision === "pending_retain"),
  };

  const exclusions = data.records
    .filter((r) => r.v32_decision === "exclude_proposed")
    .map((r) => ({ c: toV32Contract(r, raws.get(r.adam_contract) ?? null, snap.view), inSelection: inWindow(r) && r.v3_kind === "original_metadata", included: ids.has(r.adam_contract) }));
  const linkedActs = data.records
    .filter((r) => inWindow(r) && r.v3_kind !== "original_metadata")
    .map((r) => toV32Contract(r, raws.get(r.adam_contract) ?? null, snap.view));

  const contractValueKnown = contracts.filter((c) => c.contractValue !== null);
  const followKnown = linkedActs.map((c) => num(c.record.analysis_value_without_vat)).filter((v): v is number => v !== null);
  const amounts = {
    contractValue: contractValueKnown.reduce((s, c) => s + (c.contractValue ?? 0), 0),
    contractValueKnown: contractValueKnown.length,
    contractValueMissing: contracts.length - contractValueKnown.length,
    allocatable: allocKnown ? allocSum : null,
    allocatableKnownRows: allocKnown,
    contractorRows,
    followUp: followKnown.length ? followKnown.reduce((s, v) => s + v, 0) : null,
    followUpKnown: followKnown.length,
    followUpCount: linkedActs.length,
  };

  const coverage = {
    i1: { num: a.singleBid.den, den: x.i1_coverage_den },
    i2: { num: a.nonCompetitive.den, den: a.totalContracts },
    i3: { num: a.totalContracts - x.contractor_missing, den: a.totalContracts },
  };

  // Reference comparison against the published metric row for this exact snapshot.
  const ref = metrics.find((m) => metricKey(m as never) === metricKey({ municipality: snap.municipality, months: snap.period, scenario: snap.scenario, view: snap.view }));
  const mismatches: string[] = [];
  if (ref) {
    const actual: Record<string, number> = {
      n: a.totalContracts, i1_num: a.singleBid.num, i1_den: a.singleBid.den, i1_uncomputable: a.singleBid.notComputable,
      i1_out_of_scope: a.singleBid.outOfScope, i2_num: a.nonCompetitive.num, i2_den: a.nonCompetitive.den,
      i2_unknown: a.nonCompetitive.unknown, i3_num: x.i3_num, i3_den: x.i3_den, contractor_missing: x.contractor_missing,
      i1_coverage_den: x.i1_coverage_den, pending_manual_n: x.pending_manual_n, proxy_n: x.proxy_n,
    };
    // The metrics API has no top_contractor_keys column; it is not compared.
    for (const f of REF_FIELDS) {
      const v = refNumber(ref[f]);
      if (v === undefined || v === null || v !== actual[f]) mismatches.push(f);
    }
    const code = selectionCode(snap.selection);
    const expB = refNumber(ref[`B_${code}`]);
    const okB = expB === undefined ? false : expB === null ? score.value === null : score.value !== null && Math.abs(expB - score.value) <= 1e-9;
    if (!okB) mismatches.push(`B_${code}`);
    const refValue = refNumber(ref["included_value_sum_not_spend"]);
    if (refValue === undefined || refValue === null || !(Math.abs(refValue - amounts.contractValue) <= 0.005)) mismatches.push("included_value_sum_not_spend");
    const refMissing = refNumber(ref["missing_values"]);
    if (refMissing === undefined || refMissing === null || refMissing !== amounts.contractValueMissing) mismatches.push("missing_values");
  }

  return {
    snapshot: snap,
    analysis: a,
    raw: x,
    score,
    contracts,
    contractors,
    contractorDetails: buildContractorDetails(contracts, contractors, data.contractors),
    blankKeyRows,
    groups: groupsOut,
    exclusions,
    linkedActs,
    amounts,
    coverage,
    reference: { found: !!ref, mismatches, ok: !!ref && mismatches.length === 0 },
  };
}

export type V32Result = ReturnType<typeof buildV32Result>;

export function municipalitiesFromMetrics(metrics: MetricRow[]) {
  return [...new Set(metrics.map((m) => String(m["municipality"])))].sort((a, b) => a.localeCompare(b, "el"));
}
