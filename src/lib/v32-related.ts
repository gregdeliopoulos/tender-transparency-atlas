import type { V32Contract } from "./v32-model";

/**
 * Presentation-only grouping of related acts. Uses ONLY documented links:
 * the manual-review parent ADAM (v32_parent_adam) or a metadata parent (v3_parent with
 * link evidence other than "none"). Titles, title candidates and AWRD wording are never used.
 */
export type LinkBasis = "manual" | "manual_provisional" | "metadata";
export interface RelatedAct {
  c: V32Contract;
  type: string; // plain Greek act type
  basis: LinkBasis | null;
  cautions: string[];
}
export interface RelatedGroup {
  parent: string;
  parentContract: V32Contract | null;
  acts: RelatedAct[];
}

const f = (c: V32Contract, k: string) => String((c.record as Record<string, string>)[k] ?? "").trim();

function actType(c: V32Contract): string {
  const cat = f(c, "v32_category");
  if (cat === "calloff") return "Εκτελεστική σύμβαση (call-off)";
  if (cat === "extension") return "Παράταση";
  const t = f(c, "v3_followup_type");
  const ev = f(c, "v3_type_evidence");
  if (ev === "predecessor_flags") {
    if (t === "modification") return "Τροποποίηση";
    if (t === "extension") return "Παράταση";
  }
  if (ev === "explicit_title" || t) return "Υπό επισκόπηση";
  return "Άγνωστο είδος";
}

export function groupRelatedActs(population: V32Contract[], linked: V32Contract[]) {
  const seen = new Set<string>();
  const candidates: V32Contract[] = [];
  for (const c of [...linked, ...population.filter((p) => ["calloff", "extension"].includes(f(p, "v32_category")))]) {
    if (!seen.has(c.adam)) { seen.add(c.adam); candidates.push(c); }
  }
  const byAdam = new Map([...population, ...linked].map((c) => [c.adam, c]));
  const groups = new Map<string, RelatedGroup>();
  const unlinked: RelatedAct[] = [];
  for (const c of candidates) {
    const cautions: string[] = [];
    const manual = f(c, "v32_parent_adam");
    const meta = f(c, "v3_link_evidence") !== "none" && f(c, "v3_link_evidence") ? f(c, "v3_parent") : "";
    let parent = "";
    let basis: LinkBasis | null = null;
    if (manual) {
      parent = manual;
      basis = /provisional/i.test(f(c, "v32_reason") + f(c, "v32_evidence_tier")) ? "manual_provisional" : "manual";
      if (meta && meta !== manual) cautions.push(`Τα στοιχεία του ΚΗΜΔΗΣ δείχνουν άλλη αρχική σύμβαση (${meta}).`);
    } else if (meta) {
      parent = meta;
      basis = "metadata";
    }
    const chain = f(c, "v3_chain_status");
    if (chain && chain !== "root_supported_by_metadata") cautions.push("Η αλυσίδα συνδέσεων δεν είναι πλήρως τεκμηριωμένη.");
    if (f(c, "v3_review_required").toLowerCase() === "true") cautions.push("Χρειάζεται επιπλέον έλεγχο.");
    const act: RelatedAct = { c, type: actType(c), basis, cautions };
    if (!parent) { unlinked.push(act); continue; }
    let g = groups.get(parent);
    if (!g) groups.set(parent, (g = { parent, parentContract: byAdam.get(parent) ?? null, acts: [] }));
    g.acts.push(act);
  }
  return { groups: [...groups.values()].sort((a, b) => a.parent.localeCompare(b.parent)), unlinked };
}

export const BASIS_LABEL: Record<LinkBasis, string> = {
  metadata: "Σύνδεση από τα στοιχεία του ΚΗΜΔΗΣ",
  manual: "Σύνδεση από χειροκίνητο έλεγχο",
  manual_provisional: "Προσωρινή σύνδεση από χειροκίνητο έλεγχο",
};
