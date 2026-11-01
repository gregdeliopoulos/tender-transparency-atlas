import type { Analysis } from "@/lib/procurement";
import { computeIndicatorScore, type IndicatorSelection } from "@/lib/indicator-score";

const number = (value: number) => value.toLocaleString("el-GR", { maximumFractionDigits: 2 });
const weight = (value: number) => value.toLocaleString("el-GR", { maximumFractionDigits: 1 });

export function IndicatorScoreCard({ analysis, selection }: { analysis: Analysis; selection: IndicatorSelection }) {
  const score = computeIndicatorScore(analysis, selection);
  return (
    <section className="panel" aria-labelledby="aggregate-score-title">
      <h2 id="aggregate-score-title" className="section-title">Συγκεντρωτικός βαθμός ενδείξεων (πειραματικός)</h2>
      {score.value === null ? (
        <div className="mt-3 text-sm text-foreground">
          <p>Ο συγκεντρωτικός βαθμός δεν μπορεί να υπολογιστεί για αυτή την επιλογή</p>
          {score.missing.map((reason) => <p key={reason} className="mt-1 text-muted-foreground">{reason}</p>)}
        </div>
      ) : (
        <p className="mt-3 font-serif text-4xl text-foreground" data-testid="aggregate-score">
          {number(score.value)}<span className="text-xl text-muted-foreground"> /100</span>
        </p>
      )}
      <dl className="mt-3 space-y-2 text-sm">
        {score.indicators.map((indicator) => (
          <div key={indicator.key} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <dt className="text-foreground">
              {indicator.name}
              {indicator.key === "repeat" && <span className="block text-xs text-muted-foreground">Μερίδιο συμβάσεων του συχνότερου αναδόχου</span>}
            </dt>
            <dd className="tabular-nums text-muted-foreground">
              {indicator.value === null ? "Μη υπολογίσιμος" : `${number(indicator.value)} /100`} · Βάρος {weight(indicator.weight)}%
            </dd>
          </div>
        ))}
      </dl>
      {selection.noncomp && (
        <p className="mt-3 text-xs text-muted-foreground">
          Άγνωστο είδος διαδικασίας: {analysis.nonCompetitive.unknown} από {analysis.totalContracts} συμβάσεις
          {analysis.totalContracts > 0 && ` (${number(100 * analysis.nonCompetitive.unknown / analysis.totalContracts)}%)`} · Εκτός παρονομαστή I2.
        </p>
      )}
      {(score.smallSample !== null || score.limitedCoverage !== null) && (
        <div className="mt-3 space-y-1 text-xs text-muted-foreground">
          {score.smallSample !== null && <p>Μικρό δείγμα ανταγωνιστικών συμβάσεων (n={score.smallSample}).</p>}
          {score.limitedCoverage && <p>Περιορισμένη κάλυψη ταξινόμησης διαδικασιών: {score.limitedCoverage.count} άγνωστες ({number(score.limitedCoverage.percent)}%).</p>}
          <p>Τα όρια 10 συμβάσεων και 20% άγνωστων είναι μόνο διαγνωστικά, όχι τεκμηριωμένα κατώφλια αξιοπιστίας, και δεν αποκλείουν από τον υπολογισμό.</p>
        </div>
      )}
      <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
        Δοκιμαστικός σταθμισμένος μέσος όρος με ίσα βάρη των επιλεγμένων υποδεικτών. Δεν αποτελεί πιθανότητα διαφθοράς ή αξιολόγηση νομιμότητας.
      </p>
      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
        Τα ίσα βάρη είναι δοκιμαστική μεθοδολογική παραδοχή, όχι εμπειρικά βέλτιστα. Οι υποδείκτες έχουν διαφορετικά σύνολα αναφοράς.
        Βαθμολογίες που βασίζονται σε διαφορετικά σύνολα υποδεικτών δεν συγκρίνονται απευθείας.
      </p>
    </section>
  );
}