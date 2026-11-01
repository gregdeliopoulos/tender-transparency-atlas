import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// Read-only connection to the user's existing external Supabase project.
// The anon key is a public, read-only credential — data access stays governed
// by the project's RLS policies. No writes anywhere.
const SUPABASE_URL = "https://bukzzvdaigwxavyjdvrb.supabase.co";
const SUPABASE_ANON_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJ1a3p6dmRhaWd3eGF2eWpkdnJiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTExMjQyMzYsImV4cCI6MjEwNjcwMDIzNn0.TYdbm857DJHB3hIOqU-ywIKuNGwTdwOBM_2SyeC8o9E";

let client: SupabaseClient | null = null;
export function getClient(): SupabaseClient | null {
  if (!client) {
    client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return client;
}

export type Period = 3 | 6 | 12;

export interface Contract {
  adam_contract: string;
  title: string | null;
  analysis_date: string | null;
  procedure_name: string | null;
  procedure_competition_class: string | null;
  bids_submitted: number | null;
  single_bid_indicator: string | null;
  cpv_codes: string | null;
  cpv_descriptions: string | null;
  analysis_value_without_vat: number | null;
}

interface ContractorRow {
  adam_contract: string;
  contractor_key: string | null;
  contractor_vat: string | null;
  contractor_name: string | null;
  allocatable_value_without_vat: number | null;
}

const PAGE = 1000;

// Fetch ALL rows (pagination only for transport; computation uses full set).
async function fetchAll<T>(build: (from: number, to: number) => any): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    out.push(...(data as T[]));
    if (!data || data.length < PAGE) break;
  }
  return out;
}

export async function fetchMunicipalities(): Promise<string[]> {
  const sb = getClient();
  if (!sb) throw new Error("NO_CONNECTION");
  const rows = await fetchAll<{ municipality: string | null }>((f, t) =>
    sb.from("contracts").select("municipality").order("municipality").range(f, t),
  );
  const correctedMunicipalityNames: Record<string, string> = {
    "Δήμος Κα��σάνδρας": "Δήμος Κασσάνδρας",
    "Δήμος Πέλλ��ς": "Δήμος Πέλλας",
  };
  return [
    ...new Set(
      rows
        .map((r) => r.municipality)
        .filter((m): m is string => !!m)
        .map((m) => correctedMunicipalityNames[m] ?? m),
    ),
  ].sort((a, b) => a.localeCompare(b, "el"));
}

export interface ContractorStat {
  key: string;
  name: string;
  vat: string | null;
  contracts: string[];
  count: number;
  share: number;
  value: number | null;
  valueShare: number | null;
}

export interface Analysis {
  municipality: string;
  period: Period;
  contracts: Contract[];
  totalContracts: number;
  singleBid: { num: number; den: number; notComputable: number; outOfScope: number };
  nonCompetitive: { num: number; den: number; unknown: number };
  contractors: ContractorStat[];
  totalAllocatable: number;
}

const CONTRACT_COLS =
  "adam_contract,title,analysis_date,procedure_name,procedure_competition_class,bids_submitted,single_bid_indicator,cpv_codes,cpv_descriptions,analysis_value_without_vat";

export async function runAnalysis(
  municipality: string,
  period: Period,
  withContractors: boolean,
): Promise<Analysis> {
  const sb = getClient();
  if (!sb) throw new Error("NO_CONNECTION");
  const pcol = `period_${period}m`;

  const contracts = await fetchAll<Contract>((f, t) =>
    sb
      .from("contracts")
      .select(CONTRACT_COLS)
      .eq("municipality", municipality)
      .eq(pcol, true)
      .order("adam_contract")
      .range(f, t),
  );

  const distinct = new Set(contracts.map((c) => c.adam_contract));

  // Indicator 1
  const sbNum = contracts.filter((c) => c.single_bid_indicator === "Ναι").length;
  const sbDen = contracts.filter(
    (c) =>
      c.procedure_competition_class === "Ανταγωνιστική" &&
      (c.single_bid_indicator === "Ναι" || c.single_bid_indicator === "Όχι"),
  ).length;
  const sbNC = contracts.filter((c) => c.single_bid_indicator === "Μη υπολογίσιμη").length;
  const sbOut = contracts.filter((c) => c.single_bid_indicator === "Εκτός πεδίου").length;

  // Indicator 2
  const ncNum = contracts.filter((c) => c.procedure_competition_class === "Μη ανταγωνιστική").length;
  const ncDen = contracts.filter(
    (c) =>
      c.procedure_competition_class === "Ανταγωνιστική" ||
      c.procedure_competition_class === "Μη ανταγωνιστική",
  ).length;
  const ncUnk = contracts.filter((c) => c.procedure_competition_class === "Άγνωστη").length;

  // Indicator 3
  let stats: ContractorStat[] = [];
  let totalAllocatable = 0;
  if (withContractors) {
    // The contractors table has no period columns: scope it to the contracts
    // of the selected municipality + period via their ΑΔΑΜ set.
    // ΑΔΑΜ list is chunked to keep request URLs short; every chunk is fully paginated.
    const adams = [...distinct];
    const rows: ContractorRow[] = [];
    const CHUNK = 150;
    for (let i = 0; i < adams.length; i += CHUNK) {
      const part = adams.slice(i, i + CHUNK);
      rows.push(
        ...(await fetchAll<ContractorRow>((f, t) =>
          sb
            .from("contractors")
            .select("adam_contract,contractor_key,contractor_vat,contractor_name,allocatable_value_without_vat")
            .eq("municipality", municipality)
            .in("adam_contract", part)
            .order("adam_contract")
            .order("contractor_key")
            .range(f, t),
        )),
      );
    }
    const map = new Map<
      string,
      { names: Map<string, number>; vat: string | null; set: Set<string>; value: number; hasValue: boolean }
    >();
    for (const r of rows) {
      if (r.allocatable_value_without_vat != null) totalAllocatable += Number(r.allocatable_value_without_vat);
      if (!r.contractor_key) continue;
      let g = map.get(r.contractor_key);
      if (!g) {
        g = { names: new Map(), vat: null, set: new Set(), value: 0, hasValue: false };
        map.set(r.contractor_key, g);
      }
      if (r.contractor_name) g.names.set(r.contractor_name, (g.names.get(r.contractor_name) ?? 0) + 1);
      if (!g.vat && r.contractor_vat) g.vat = r.contractor_vat;
      g.set.add(r.adam_contract);
      if (r.allocatable_value_without_vat != null) {
        g.value += Number(r.allocatable_value_without_vat);
        g.hasValue = true;
      }
    }
    const total = distinct.size;
    stats = [...map.entries()].map(([key, g]) => {
      const name = [...g.names.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? key;
      const value = g.hasValue ? g.value : null;
      return {
        key,
        name,
        vat: g.vat,
        contracts: [...g.set],
        count: g.set.size,
        share: total ? g.set.size / total : 0,
        value,
        valueShare: value != null && totalAllocatable > 0 ? value / totalAllocatable : null,
      };
    });
    stats.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "el"));
  }

  return {
    municipality,
    period,
    contracts,
    totalContracts: distinct.size,
    singleBid: { num: sbNum, den: sbDen, notComputable: sbNC, outOfScope: sbOut },
    nonCompetitive: { num: ncNum, den: ncDen, unknown: ncUnk },
    contractors: stats,
    totalAllocatable,
  };
}
