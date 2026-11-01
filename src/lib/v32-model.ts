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

export function toV32Contract(r: Row, raw: Row | null, view: View, eff?: { effective_bids: number | null; effective_bid_source: string; effective_single_bid: string }): V32Contract {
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
  const contracts = x.contracts.map((r) => toV32Contract(r, raws.get(r.adam_contract) ?? null, snap.view, r));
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
    for (const f of REF_FIELDS) if (Number(ref[f]) !== actual[f]) mismatches.push(f);
    if (String(ref.top_contractor_keys ?? "") !== x.top_contractor_keys) mismatches.push("top_contractor_keys");
    const code = selectionCode(snap.selection);
    const rb = ref[`B_${code}`];
    const expB = rb === null || rb === undefined || rb === "" ? null : Number(rb);
    const okB = expB === null ? score.value === null : score.value !== null && Math.abs(expB - score.value) <= 1e-9;
    if (!okB) mismatches.push(`B_${code}`);
    if (Math.abs(Number(ref.included_value_sum_NOT_spend) - amounts.contractValue) > 0.005) mismatches.push("included_value_sum_NOT_spend");
    if (Number(ref.missing_values) !== amounts.contractValueMissing) mismatches.push("missing_values");
  }

  return {
    snapshot: snap,
    analysis: a,
    raw: x,
    score,
    contracts,
    contractors,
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
  return [...new Set(metrics.map((m) => String(m.municipality)))].sort((a, b) => a.localeCompare(b, "el"));
}
