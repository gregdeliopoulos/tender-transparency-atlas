import type { Analysis } from "./procurement-v32";

export type IndicatorSelection = { single: boolean; noncomp: boolean; repeat: boolean };
type ScoreInput = Pick<Analysis, "singleBid" | "nonCompetitive" | "contractors" | "totalContracts">;

export function hasSelectedIndicator(selection: IndicatorSelection): boolean {
  return selection.single || selection.noncomp || selection.repeat;
}

// Operates exclusively on the complete, already computed analysis snapshot.
export function computeIndicatorScore(r: ScoreInput, selection: IndicatorSelection) {
  const maxCount = r.contractors.reduce((max, s) => Math.max(max, s.count), 0);
  const definitions = [
    {
      key: "single" as const,
      name: "Μία μόνο προσφορά",
      value: r.singleBid.den > 0 ? 100 * r.singleBid.num / r.singleBid.den : null,
      missing: "Δεν υπάρχουν υπολογίσιμες συμβάσεις από ανταγωνιστικές διαδικασίες (παρονομαστής I1=0).",
    },
    {
      key: "noncomp" as const,
      name: "Μη ανταγωνιστική διαδικασία",
      value: r.nonCompetitive.den > 0 ? 100 * r.nonCompetitive.num / r.nonCompetitive.den : null,
      missing: "Δεν υπάρχουν συμβάσεις με γνωστό είδος διαδικασίας (παρονομαστής I2=0).",
    },
    {
      key: "repeat" as const,
      name: "Ι3 – Συγκέντρωση αναθέσεων στον συχνότερο ανάδοχο",
      value: r.totalContracts > 0 && maxCount > 0 ? 100 * maxCount / r.totalContracts : null,
      missing: r.totalContracts === 0
        ? "Δεν υπάρχουν συμβάσεις στο επιλεγμένο διάστημα (παρονομαστής I3-A=0)."
        : "Δεν υπάρχουν αναγνωρίσιμοι ανάδοχοι με συμβάσεις για τον I3-A.",
    },
  ];
  const selected = definitions.filter((d) => selection[d.key]);
  const indicators = selected.map((d) => ({ ...d, weight: 100 / selected.length }));
  const missing = indicators.filter((d) => d.value === null).map((d) => d.missing);
  let value: number | null = null;
  if (selected.length > 0 && missing.length === 0) {
    let sum = 0;
    for (const indicator of selected) {
      if (indicator.value === null) break;
      sum += indicator.value;
    }
    value = sum / selected.length;
  }
  const smallSample = selection.single && r.singleBid.den > 0 && r.singleBid.den < 10
    ? r.singleBid.den : null;
  const unknownPercent = r.totalContracts > 0 ? 100 * r.nonCompetitive.unknown / r.totalContracts : null;
  const limitedCoverage = selection.noncomp && unknownPercent !== null && unknownPercent > 20
    ? { count: r.nonCompetitive.unknown, percent: unknownPercent } : null;
  return { value, indicators, missing, smallSample, limitedCoverage };
}
