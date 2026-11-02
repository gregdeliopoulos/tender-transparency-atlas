// Simulated KHMDHS v3.2 PostgREST API built from the audited offline fixture, shaped like
// the real views: text columns (empty → null), numeric metrics, numeric stage_row_id,
// lowercase included_value_sum_not_spend, no top_contractor_keys, Content-Range paging.
import fs from "node:fs";
import zlib from "node:zlib";
import path from "node:path";
import { V32_VIEWS } from "@/lib/v32-config";

type Obj = Record<string, unknown>;
interface Fixture {
  contracts_raw: Obj[];
  contractors_raw: Obj[];
  records_overlay: Obj[];
  expected_metrics: Obj[];
  manual_overlay: Obj[];
}

let cached: Fixture | null = null;
export function loadFixture(): Fixture {
  if (!cached) {
    const p = path.resolve(__dirname, "../../test-fixtures/v32/fixture.json.gz");
    cached = JSON.parse(zlib.gunzipSync(fs.readFileSync(p)).toString("utf8")) as Fixture;
  }
  return cached;
}

const text = (v: unknown) => (v === undefined || v === null || v === "" ? null : String(v));
const textRow = (r: Obj) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, text(v)]));
const numOrNull = (v: unknown) => (v === "" || v === null || v === undefined ? null : Number(v));
const cmp = (a: unknown, b: unknown) => String(a ?? "").localeCompare(String(b ?? ""), "en");

export function buildApiTables() {
  const f = loadFixture();
  const manual = new Map(f.manual_overlay.map((m) => [String(m["adam_contract"]), m]));
  const records = f.records_overlay
    .map((r) => {
      const m = manual.get(String(r["adam_contract"]));
      return textRow({
        ...r,
        v32_reason: m?.["reason"] ?? "",
        v32_source: m?.["source"] ?? "",
        v32_source_section: m?.["source_section"] ?? "",
        v32_evidence_tier: m?.["evidence_tier"] ?? "",
        v32_evidence_pages: m?.["evidence_pages"] ?? "",
      });
    })
    .sort((a, b) => cmp(a["adam_contract"], b["adam_contract"]));
  const contracts = f.contracts_raw.map(textRow).sort((a, b) => cmp(a["adam_contract"], b["adam_contract"]));
  const contractors = f.contractors_raw.map((r, i) => ({ stage_row_id: i + 1, ...textRow(r) }));
  const NUMERIC = /^(n|months|i\d_.*|contractor_missing|missing_values|B_\d+|b123_.*|pending_manual_n|proxy_n)$/;
  const metrics = f.expected_metrics.map((e) => {
    const o: Obj = {};
    for (const [k, v] of Object.entries(e)) {
      if (k === "top_contractor_keys") continue; // not exposed by the real API
      if (k === "included_value_sum_NOT_spend") o["included_value_sum_not_spend"] = numOrNull(v);
      else o[k] = NUMERIC.test(k) ? numOrNull(v) : v;
    }
    return o;
  });
  return { [V32_VIEWS.contracts.name]: contracts, [V32_VIEWS.contractors.name]: contractors, [V32_VIEWS.records.name]: records, [V32_VIEWS.metrics.name]: metrics } as Record<string, Obj[]>;
}

export interface MockLog {
  urls: string[];
  headers: Record<string, string>[];
}

/** fetch() replacement honouring limit/offset and returning Content-Range like PostgREST. */
export function createMockFetch(tables = buildApiTables(), log: MockLog = { urls: [], headers: [] }, tamper?: (view: string, offset: number, page: Obj[]) => Obj[]) {
  const impl = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    log.urls.push(url.toString());
    log.headers.push({ ...(init?.headers as Record<string, string>) });
    const view = url.pathname.split("/").pop() ?? "";
    const rows = tables[view];
    if (!rows) return new Response("[]", { status: 404 });
    const limit = Number(url.searchParams.get("limit"));
    const offset = Number(url.searchParams.get("offset"));
    let page = rows.slice(offset, offset + limit);
    if (tamper) page = tamper(view, offset, page);
    const end = offset + Math.max(page.length, 1) - 1;
    return new Response(JSON.stringify(page), {
      status: 200,
      headers: { "content-type": "application/json", "content-range": `${offset}-${end}/${rows.length}` },
    });
  };
  return { fetch: impl as typeof fetch, log };
}
