import type { Row } from "./procurement-v32";
import {
  V32_FINGERPRINT,
  V32_PAGE_SIZE,
  V32_REQUIRED_COLUMNS,
  V32_SUPABASE_URL,
  V32_VIEWS,
} from "./v32-config";

export type MetricRow = Record<string, unknown>;
export interface V32Dataset {
  contracts: Row[];
  contractors: Row[];
  records: Row[];
}
export interface V32Source {
  mode: "live" | "mock";
  loadMetrics(signal: AbortSignal): Promise<MetricRow[]>;
  loadDataset(signal: AbortSignal): Promise<V32Dataset>;
}

export class V32DataError extends Error {}

type Fetch = typeof fetch;

/** Fetch every page of a view with stable ordering and verify completeness. */
export async function fetchAllPages(
  view: keyof typeof V32_VIEWS,
  key: string,
  signal: AbortSignal,
  fetchImpl: Fetch = fetch,
): Promise<Record<string, unknown>[]> {
  const spec = V32_VIEWS[view];
  const expected = V32_FINGERPRINT[view];
  const out: Record<string, unknown>[] = [];
  for (let offset = 0; ; offset += V32_PAGE_SIZE) {
    const url = `${V32_SUPABASE_URL}/rest/v1/${spec.name}?select=*&order=${spec.order}&limit=${V32_PAGE_SIZE}&offset=${offset}`;
    // apikey header only — the publishable key is not a JWT, so no Bearer token.
    const res = await fetchImpl(url, {
      method: "GET",
      headers: { apikey: key, Accept: "application/json", Prefer: "count=exact" },
      signal,
    });
    if (!res.ok) throw new V32DataError(`${spec.name}: HTTP ${res.status}`);
    const total = Number((res.headers.get("content-range") ?? "").split("/")[1]);
    if (total !== expected)
      throw new V32DataError(`${spec.name}: μη αναμενόμενο σύνολο εγγραφών (${total || "άγνωστο"} αντί ${expected})`);
    const page = (await res.json()) as unknown;
    if (!Array.isArray(page)) throw new V32DataError(`${spec.name}: μη έγκυρη απάντηση`);
    const want = Math.min(V32_PAGE_SIZE, expected - offset);
    if (page.length !== want)
      throw new V32DataError(`${spec.name}: ελλιπής σελίδα στη θέση ${offset} (${page.length} αντί ${want})`);
    out.push(...(page as Record<string, unknown>[]));
    if (out.length >= expected) break;
  }
  return out;
}

function toTextRows(view: string, rows: Record<string, unknown>[], cols: readonly string[]): Row[] {
  return rows.map((r, i) => {
    const o: Record<string, string> = {};
    for (const [k, v] of Object.entries(r)) {
      if (v === null || v === undefined) o[k] = "";
      else if (typeof v === "string") o[k] = v;
      else if (k === "stage_row_id" && typeof v === "number") o[k] = String(v);
      else throw new V32DataError(`${view}: μη κειμενική τιμή στο πεδίο ${k} (γραμμή ${i})`);
    }
    for (const c of cols) if (!(c in o)) throw new V32DataError(`${view}: λείπει η στήλη ${c}`);
    return o as Row; // required columns verified above
  });
}

function assertUnique(view: string, rows: Row[], id: string) {
  const s = new Set(rows.map((r) => r[id]));
  if (s.size !== rows.length || s.has("")) throw new V32DataError(`${view}: διπλά ή κενά αναγνωριστικά ${id}`);
}

/** Pure validation of the audited dataset fingerprint. Throws on any incompatibility. */
export function validateV32Dataset(d: V32Dataset): V32Dataset {
  const f = V32_FINGERPRINT;
  if (d.contracts.length !== f.contracts || d.contractors.length !== f.contractors || d.records.length !== f.records)
    throw new V32DataError("Ασύμβατο πλήθος εγγραφών με την ελεγμένη έκδοση v3.2");
  for (const [k, rows] of [["contracts", d.contracts], ["contractors", d.contractors], ["records", d.records]] as const)
    for (const c of V32_REQUIRED_COLUMNS[k]) if (!(c in (rows[0] ?? {}))) throw new V32DataError(`${k}: λείπει η στήλη ${c}`);
  assertUnique("contracts", d.contracts, "adam_contract");
  assertUnique("records", d.records, "adam_contract");
  if (d.contractors.some((r) => "stage_row_id" in r)) assertUnique("contractors", d.contractors, "stage_row_id");
  const ids = new Set(d.contracts.map((r) => r.adam_contract));
  if (d.records.some((r) => !ids.has(r.adam_contract)))
    throw new V32DataError("Τα ΑΔΑΜ του overlay δεν αντιστοιχούν στις αρχικές συμβάσεις");
  const counts: Record<string, number> = {};
  for (const r of d.records) counts[r.v32_decision] = (counts[r.v32_decision] ?? 0) + 1;
  for (const [k, n] of Object.entries(f.decisions))
    if (counts[k] !== n) throw new V32DataError(`Ασύμβατη επισκόπηση v3.2 (${k}: ${counts[k] ?? 0} αντί ${n})`);
  return d;
}

export function metricKey(m: { municipality: unknown; months: unknown; scenario: unknown; view: unknown }) {
  return `${m.municipality}|${Number(m.months)}|${m.scenario}|${m.view}`;
}

export function validateV32Metrics(rows: MetricRow[]): MetricRow[] {
  if (rows.length !== V32_FINGERPRINT.metrics) throw new V32DataError("Ασύμβατο πλήθος γραμμών αναφοράς");
  for (const c of V32_REQUIRED_COLUMNS.metrics)
    if (!(c in (rows[0] ?? {}))) throw new V32DataError(`metrics: λείπει η στήλη ${c}`);
  const keys = new Set(rows.map((r) => metricKey(r as never)));
  if (keys.size !== rows.length) throw new V32DataError("metrics: διπλά κλειδιά αναφοράς");
  return rows;
}

let datasetCache: V32Dataset | null = null;
let metricsCache: MetricRow[] | null = null;

export function createLiveV32Source(key: string, fetchImpl: Fetch = fetch): V32Source {
  return {
    mode: "live",
    async loadMetrics(signal) {
      if (metricsCache) return metricsCache;
      const rows = await fetchAllPages("metrics", key, signal, fetchImpl);
      metricsCache = validateV32Metrics(rows);
      return metricsCache;
    },
    async loadDataset(signal) {
      if (datasetCache) return datasetCache;
      const [c, k, r] = [
        await fetchAllPages("contracts", key, signal, fetchImpl),
        await fetchAllPages("contractors", key, signal, fetchImpl),
        await fetchAllPages("records", key, signal, fetchImpl),
      ];
      const d = validateV32Dataset({
        contracts: toTextRows("contracts", c, V32_REQUIRED_COLUMNS.contracts),
        contractors: toTextRows("contractors", k, V32_REQUIRED_COLUMNS.contractors),
        records: toTextRows("records", r, V32_REQUIRED_COLUMNS.records),
      });
      datasetCache = d;
      return d;
    },
  };
}

export function __resetV32Cache() {
  datasetCache = null;
  metricsCache = null;
}
