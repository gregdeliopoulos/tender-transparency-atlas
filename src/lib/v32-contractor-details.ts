// Descriptive contractor statistics only; does not change I1–I3 or B.
// CPV 2008 divisions (short Greek labels), Regulation (EC) 213/2008, Annex I:
// https://eur-lex.europa.eu/legal-content/EL/TXT/?uri=CELEX:32008R0213
const DIVISIONS: Record<string, string> = {
  "03": "Γεωργικά, κτηνοτροφικά, αλιευτικά και δασικά προϊόντα",
  "09": "Πετρελαϊκά προϊόντα, καύσιμα και ενέργεια",
  "14": "Εξορυκτικά προϊόντα και βασικά μέταλλα",
  "15": "Τρόφιμα, ποτά και καπνός",
  "16": "Γεωργικά μηχανήματα",
  "18": "Ρουχισμός, υποδήματα και αποσκευές",
  "19": "Δέρμα, υφάσματα, πλαστικό και καουτσούκ",
  "22": "Έντυπο υλικό",
  "24": "Χημικά προϊόντα",
  "30": "Μηχανήματα και εξοπλισμός γραφείου και υπολογιστών",
  "31": "Ηλεκτρολογικός εξοπλισμός και φωτισμός",
  "32": "Εξοπλισμός επικοινωνιών, τηλεπικοινωνιών και ραδιοτηλεόρασης",
  "33": "Ιατρικός εξοπλισμός, φάρμακα και προϊόντα ατομικής περιποίησης",
  "34": "Εξοπλισμός και βοηθητικά μέσα μεταφοράς",
  "35": "Εξοπλισμός ασφάλειας, πυρόσβεσης, αστυνομίας και άμυνας",
  "37": "Μουσικά όργανα, αθλητισμός, παιχνίδια και καλλιτεχνικά υλικά",
  "38": "Εργαστηριακός, οπτικός εξοπλισμός και εξοπλισμός ακριβείας",
  "39": "Έπιπλα, οικιακές συσκευές και προϊόντα καθαρισμού",
  "41": "Συλλογή και καθαρισμός νερού",
  "42": "Μηχανήματα βιομηχανικών εγκαταστάσεων",
  "43": "Μηχανήματα ορυχείων, λατομείων και κατασκευών",
  "44": "Δομές και υλικά κατασκευαστικών έργων",
  "45": "Κατασκευαστικές εργασίες",
  "48": "Λογισμικό και συστήματα πληροφορικής",
  "50": "Υπηρεσίες επισκευής και συντήρησης",
  "51": "Υπηρεσίες εγκατάστασης (εκτός λογισμικού)",
  "55": "Υπηρεσίες ξενοδοχείων, εστιατορίων και λιανικού εμπορίου",
  "60": "Υπηρεσίες μεταφορών (εκτός αποβλήτων)",
  "63": "Βοηθητικές υπηρεσίες μεταφορών και ταξιδιωτικών πρακτορείων",
  "64": "Ταχυδρομικές και τηλεπικοινωνιακές υπηρεσίες",
  "65": "Υπηρεσίες κοινής ωφέλειας",
  "66": "Χρηματοπιστωτικές και ασφαλιστικές υπηρεσίες",
  "70": "Υπηρεσίες ακινήτων",
  "71": "Υπηρεσίες αρχιτεκτονικής, μηχανικών, κατασκευών και επίβλεψης",
  "72": "Υπηρεσίες πληροφορικής, ανάπτυξης λογισμικού και υποστήριξης",
  "73": "Υπηρεσίες έρευνας και ανάπτυξης",
  "75": "Υπηρεσίες δημόσιας διοίκησης, άμυνας και κοινωνικής ασφάλισης",
  "76": "Υπηρεσίες πετρελαίου και φυσικού αερίου",
  "77": "Υπηρεσίες γεωργίας, δασοκομίας, φυτοκομίας, υδατοκαλλιέργειας και μελισσοκομίας",
  "79": "Επιχειρηματικές, νομικές, συμβουλευτικές και συναφείς υπηρεσίες",
  "80": "Υπηρεσίες εκπαίδευσης και επιμόρφωσης",
  "85": "Υγειονομικές και κοινωνικές υπηρεσίες",
  "90": "Λύματα, απορρίμματα, καθαρισμός και περιβαλλοντικές υπηρεσίες",
  "92": "Ψυχαγωγικές, πολιτιστικές και αθλητικές υπηρεσίες",
  "98": "Λοιπές κοινοτικές, κοινωνικές και ατομικές υπηρεσίες",
};

export type AllocationRow = { adam_contract: string; contractor_key: string; allocatable_value_without_vat: string };
export type ContractorInput = { key: string; contracts: readonly string[] };
export type ContractInput = { adam: string; cpvCodes: string };
export type CpvGroup = { key: string; label: string; count: number; known: number; value: number | null };
export type ContractorDetail = {
  count: number; known: number; total: number | null; average: number | null;
  share: number | null; groups: CpvGroup[]; ambiguous: number;
};

export function cpvGroupKey(codes: string): string {
  const keys = new Set<string>();
  for (const token of (codes || "").split(/[|;,\n]/)) {
    const m = /^(\d{2})\d{6}(?:-\d)?$/.exec(token.trim());
    const division = m?.[1];
    if (division && Object.hasOwn(DIVISIONS, division)) keys.add(division);
  }
  return keys.size > 1 ? "multiple" : keys.values().next().value ?? "unknown";
}

export function cpvGroupLabel(key: string): string {
  return key === "multiple" ? "Πολλαπλές κατηγορίες CPV" :
    key === "unknown" ? "Μη διαθέσιμος CPV" : DIVISIONS[key] ?? "Μη διαθέσιμος CPV";
}

function parseAmount(value: string): number | null {
  if (!value?.trim()) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** One value per distinct contractor / ADAM. Repeated identical known values count once;
 * conflicting values or mixed known/unknown repeated rows remain unresolved, never invented. */
function resolveAllocation(values: readonly (number | null)[]): { value: number | null; ambiguous: boolean } {
  if (values.length === 0 || values.every((v) => v === null)) return { value: null, ambiguous: false };
  const first = values[0] ?? null;
  return first !== null && values.every((v) => v === first)
    ? { value: first, ambiguous: false }
    : { value: null, ambiguous: true };
}

export function buildContractorDetails(
  contracts: readonly ContractInput[],
  contractors: readonly ContractorInput[],
  rows: readonly AllocationRow[],
) {
  const byAdam = new Map(contracts.map((c) => [c.adam, c]));
  const allocations = new Map<string, Map<string, (number | null)[]>>();
  for (const row of rows) {
    const key = row.contractor_key.trim();
    if (!key || !byAdam.has(row.adam_contract)) continue;
    let group = allocations.get(key);
    if (!group) allocations.set(key, (group = new Map()));
    let values = group.get(row.adam_contract);
    if (!values) group.set(row.adam_contract, (values = []));
    values.push(parseAmount(row.allocatable_value_without_vat));
  }
  const byKey = new Map<string, ContractorDetail>();
  let totalKnown = 0;
  let knownPairs = 0;
  let totalPairs = 0;
  for (const contractor of contractors) {
    const ids = [...new Set(contractor.contracts)].filter((id) => byAdam.has(id));
    const groups = new Map<string, CpvGroup>();
    let known = 0;
    let total = 0;
    let ambiguous = 0;
    for (const id of ids) {
      const key = cpvGroupKey(byAdam.get(id)!.cpvCodes);
      const allocation = resolveAllocation(allocations.get(contractor.key)?.get(id) ?? []);
      if (allocation.ambiguous) ambiguous++;
      let group = groups.get(key);
      if (!group) groups.set(key, (group = { key, label: cpvGroupLabel(key), count: 0, known: 0, value: null }));
      group.count++;
      if (allocation.value !== null) {
        group.known++;
        group.value = (group.value ?? 0) + allocation.value;
        known++;
        total += allocation.value;
      }
    }
    const detail: ContractorDetail = {
      count: ids.length, known, total: known ? total : null, average: known ? total / known : null,
      share: null, groups: [...groups.values()].sort((a, b) => a.key.localeCompare(b.key)), ambiguous,
    };
    byKey.set(contractor.key, detail);
    totalKnown += total;
    knownPairs += known;
    totalPairs += ids.length;
  }
  for (const detail of byKey.values()) {
    detail.share = detail.total !== null && totalKnown > 0 ? 100 * detail.total / totalKnown : null;
  }
  return { byKey, totalKnown: knownPairs ? totalKnown : null, knownPairs, totalPairs };
}

export type ContractorSort = "default" | "count" | "total" | "average" | "share";
export function sortContractors<T extends { key: string; count: number }>(
  rows: readonly T[], byKey: ReadonlyMap<string, ContractorDetail>,
  sort: ContractorSort, direction: "asc" | "desc",
): T[] {
  if (sort === "default") return [...rows];
  const value = (c: T): number | null => sort === "count" ? c.count : byKey.get(c.key)?.[sort] ?? null;
  return [...rows].sort((a, b) => {
    const x = value(a), y = value(b);
    if (x === null) return y === null ? 0 : 1;
    if (y === null) return -1;
    return direction === "asc" ? x - y : y - x;
  });
}
