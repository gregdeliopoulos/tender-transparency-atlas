// Fixed configuration for the isolated KHMDHS v3.2 test API (read-only views).
// Only the publishable key is read from the build env; never a service/secret key.
export const V32_SUPABASE_URL = "https://cbyqsdzzfbvwhvtakomq.supabase.co";

export function getV32PublishableKey(): string | null {
  // Intentionally public client configuration for the external TEST project (not a secret).
  const key: string = "sb_publishable_c0G6JrlX-dLBYc1OQyCYrw_eUbgZPwp".trim();
  // Only accept the opaque publishable format; anything else (JWT / secret) is refused.
  return key && key.startsWith("sb_publishable_") ? key : null;
}

export const V32_PAGE_SIZE = 500;

// Fingerprint of the audited dataset. Any deviation fails closed.
export const V32_FINGERPRINT = {
  version: "KHMDHS v3.2 · 2026-10-23",
  contracts: 9130,
  contractors: 9688,
  records: 9130,
  metrics: 684,
  decisions: { exclude_proposed: 10, retain_candidate: 4, pending_retain: 11 },
} as const;

export const V32_VIEWS = {
  contracts: { name: "khmdhs_v32_contracts", order: "adam_contract.asc", id: "adam_contract" },
  contractors: { name: "khmdhs_v32_contractors", order: "stage_row_id.asc", id: "stage_row_id" },
  records: { name: "khmdhs_v32_records", order: "adam_contract.asc", id: "adam_contract" },
  metrics: {
    name: "khmdhs_v32_metrics",
    order: "municipality.asc,months.asc,scenario.asc,view.asc",
    id: null,
  },
} as const;

export const V32_REQUIRED_COLUMNS = {
  contracts: ["adam_contract", "municipality", "title", "procedure_name", "cpv_codes", "cpv_descriptions", "bids_submitted"],
  contractors: ["adam_contract", "contractor_key", "contractor_vat", "contractor_name", "allocatable_value_without_vat"],
  records: [
    "adam_contract", "municipality", "v3_date", "analysis_date", "v3_kind", "v3_root", "v3_initial_value",
    "procedure_competition_class", "bids_submitted", "v32_decision", "v32_proxy_bids", "v32_proxy_source",
    "v32_proxy_kind", "v32_category", "v32_reason", "v32_source", "v32_evidence_tier", "v32_evidence_pages",
    "v32_review_status", "v32_historical_cancellation", "v32_corrected_cancellation", "analysis_value_without_vat",
  ],
  metrics: ["municipality", "months", "scenario", "view", "n", "i1_num", "i1_den", "i2_num", "i2_den", "i3_num", "i3_den",
    "i1_uncomputable", "i1_out_of_scope", "i2_unknown", "contractor_missing", "i1_coverage_den", "pending_manual_n", "proxy_n",
    "B_1", "B_2", "B_3", "B_12", "B_13", "B_23", "B_123", "included_value_sum_not_spend", "missing_values"],
} as const;
