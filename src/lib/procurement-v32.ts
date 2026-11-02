// Pure offline/staging adapter. It never fetches or writes to a database.
// Typing only (no behaviour change): named columns of the text-only v3.2 views,
// so strict index-signature checks accept property access. Callers validate presence.
type V32Column =
  | 'adam_contract' | 'municipality' | 'title' | 'procedure_name' | 'cpv_codes' | 'cpv_descriptions'
  | 'bids_submitted' | 'contractor_key' | 'contractor_vat' | 'contractor_name' | 'allocatable_value_without_vat'
  | 'v3_date' | 'analysis_date' | 'v3_kind' | 'v3_root' | 'v3_initial_value' | 'procedure_competition_class'
  | 'v32_decision' | 'v32_proxy_bids' | 'v32_proxy_source' | 'v32_proxy_kind' | 'v32_category' | 'v32_reason'
  | 'v32_source' | 'v32_evidence_tier' | 'v32_evidence_pages' | 'v32_review_status'
  | 'v32_historical_cancellation' | 'v32_corrected_cancellation' | 'analysis_value_without_vat';
export type Row = { [K in V32Column]: string } & { v32_source_section?: string } & Record<string, string>;
export type Scenario = 'original_v3' | 'corrected_no_proxy' | 'corrected_eligible_proxy';
export type View = 'historical_2026_03_31' | 'corrected_review_2026_10_23';
export type Period = 3 | 6 | 12;
export interface Analysis {
  totalContracts: number;
  singleBid: {num:number; den:number; notComputable:number; outOfScope:number};
  nonCompetitive: {num:number; den:number; unknown:number};
  contractors: {key:string; count:number; contracts:string[]}[];
}
const starts = {3:'2026-01-01',6:'2025-10-01',12:'2025-04-01'};
export function analyzeV32(records: Row[], contractors: Row[], municipality:string,
  period:Period, scenario:Scenario, view:View) {
  if (!Object.hasOwn(starts,period)) throw new Error('Invalid period');
  if (!['original_v3','corrected_no_proxy','corrected_eligible_proxy'].includes(scenario)) throw new Error('Invalid scenario');
  if (!['historical_2026_03_31','corrected_review_2026_10_23'].includes(view)) throw new Error('Invalid view');
  const rows = records.filter(r => r.municipality === municipality &&
    r.v3_date >= starts[period] && r.v3_date <= '2026-03-31' &&
    r.v3_kind === 'original_metadata' &&
    (scenario === 'original_v3' || r.v32_decision !== 'exclude_proposed'));
  const ids = new Set(rows.map(r => r.adam_contract));
  if (ids.size !== rows.length) throw new Error('Duplicate ADAM in population');
  const effective = rows.map(r => {
    const proxy = scenario === 'corrected_eligible_proxy' && r.v32_decision === 'retain_candidate';
    if (proxy && r.bids_submitted.trim()) throw new Error('Proxy would overwrite raw bids');
    const raw = proxy ? r.v32_proxy_bids : r.bids_submitted;
    const n = raw.trim() ? Number(raw) : NaN;
    const bid = Number.isFinite(n) && Number.isInteger(n) && n >= 1 ? n : null;
    const competitive = r.procedure_competition_class === 'Ανταγωνιστική';
    return {...r, raw_analysis_date:r.analysis_date, analysis_date:r.v3_date,
      effective_bids:bid, effective_bid_source:proxy ? 'conditional_api_proxy' : 'raw',
      effective_single_bid:competitive ? (bid === null ? 'Μη υπολογίσιμη' : bid === 1 ? 'Ναι' : 'Όχι') : 'Εκτός πεδίου'};
  });
  const eligible = effective.filter(r => r.procedure_competition_class === 'Ανταγωνιστική' && r.effective_bids !== null);
  const competitive = rows.filter(r => r.procedure_competition_class === 'Ανταγωνιστική').length;
  const noncomp = rows.filter(r => r.procedure_competition_class === 'Μη ανταγωνιστική').length;
  const groups = new Map<string,Set<string>>(); const covered = new Set<string>();
  for (const c of contractors) {
    if (!ids.has(c.adam_contract)) continue;
    const key = c.contractor_key.trim(); if (!key) continue;
    if (!groups.has(key)) groups.set(key,new Set());
    groups.get(key)!.add(c.adam_contract); covered.add(c.adam_contract);
  }
  const stats = [...groups].map(([key,set]) => ({key,count:set.size,contracts:[...set].sort()}))
    .sort((a,b) => b.count-a.count || a.key.localeCompare(b.key));
  const top = stats[0]?.count ?? 0;
  const analysis:Analysis = {
    totalContracts:ids.size,
    singleBid:{num:eligible.filter(r => r.effective_bids===1).length,den:eligible.length,
      notComputable:competitive-eligible.length,outOfScope:noncomp},
    nonCompetitive:{num:noncomp,den:competitive+noncomp,unknown:rows.length-competitive-noncomp},
    contractors:stats,
  };
  return {analysis, contracts:effective, selection:{municipality,period,scenario,view},
    i3_num:top, i3_den:ids.size, contractor_missing:ids.size-covered.size,
    i1_coverage_den:competitive, top_contractor_keys:stats.filter(s=>s.count===top).map(s=>s.key).sort().join(' | '),
    pending_manual_n:rows.filter(r=>r.v32_decision==='pending_retain').length,
    proxy_n:effective.filter(r=>r.effective_bid_source==='conditional_api_proxy').length,
    status:'conditional_not_final', cancellationPolicy:'pending: both views intentionally have equal counts'};
}
