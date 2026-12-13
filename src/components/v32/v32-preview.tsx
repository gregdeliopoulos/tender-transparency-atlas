import { sortContractors, type ContractorSort } from "@/lib/v32-contractor-details";
import { Fragment, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { hasSelectedIndicator, type IndicatorSelection } from "@/lib/indicator-score-v32";
import type { Period, Scenario, View } from "@/lib/procurement-v32";
import type { MetricRow, V32Source } from "@/lib/v32-api";
import { V32_FINGERPRINT } from "@/lib/v32-config";
import {
  buildV32Result,
  municipalitiesFromMetrics,
  type V32Contract,
  type V32Result,
  type V32Snapshot,
} from "@/lib/v32-model";

export const CONDITIONAL_LABEL = "Πειραματικό αποτέλεσμα — υπό όρους";
export const NOT_CONFIGURED = "Η δοκιμαστική σύνδεση δεν έχει ρυθμιστεί";
const DEFAULT_MUNI = "Δήμος Θεσσαλονίκης";

// The end user does not choose a processing version: the app always uses the corrected
// research scenario without proxy bid values, at the historical reference date 31/03/2026.
// The other scenarios/views stay in the data and computation code for sensitivity analysis.
export const FIXED_SCENARIO: Scenario = "corrected_no_proxy";
export const FIXED_VIEW: View = "historical_2026_03_31";
const PERIOD_LABEL: Record<Period, string> = {
  3: "01/01/2026 – 31/03/2026",
  6: "01/10/2025 – 31/03/2026",
  12: "01/04/2025 – 31/03/2026",
};
const IND_LABEL = [
  ["single", "Ι1 · Μία μόνο προσφορά"],
  ["noncomp", "Ι2 · Μη ανταγωνιστική διαδικασία"],
  ["repeat", "Ι3 – Συγκέντρωση αναθέσεων στον συχνότερο ανάδοχο"],
] as const;

const fmt = (v: number, d = 2) => v.toLocaleString("el-GR", { maximumFractionDigits: d });
const pct = (n: number, d: number) => (d > 0 ? `${fmt((100 * n) / d, 1)}%` : "—");
const eur = (v: number | null) =>
  v == null ? "άγνωστη" : v.toLocaleString("el-GR", { style: "currency", currency: "EUR" });
const isoDate = (s: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : s || "—";
};

// Presentation-only cleanup of review reasons: drops internal review notes (file names,
// developer remarks, non-Greek internal memos). The underlying data stay intact.
const DEV_NOTE_FRAGMENTS = ["απόσπασμα χρήστη", "κατά audit", "επιβεβαιωμένη από χρήστη", "ελεγμένα PDF εκτελεστικής και μητρικής", "PDF"];
function plainReason(reason: string): string {
  let t = (reason.split(";")[0] ?? "").trim();
  if (!/[Ά-ώΑ-Ωα-ω]/.test(t)) return ""; // internal note, not for display
  for (const f of DEV_NOTE_FRAGMENTS) t = t.replaceAll(f, "");
  return t.replace(/\s+/g, " ").replace(/^[\s,·]+|[\s,·]+$/g, "");
}

function withAdamLinks(text: string) {
  return text.split(/(\d{2}(?:SYMV|AWRD)\d{9})(?!\d)/g).map((part, index) =>
    index % 2 === 0 ? part : (
      <a
        key={index}
        className="link-btn"
        href={`https://cerpp.eprocurement.gov.gr/upgkimdis/unprotected/home.xhtml?referenceNumber=${part}`}
        target="_blank"
        rel="noopener noreferrer"
        title="Άνοιγμα στο ΚΗΜΔΗΣ σε νέα καρτέλα"
      >
        {part}
      </a>
    ),
  );
}

type Drill = { title: string; rows: V32Contract[]; note?: string | undefined };

export function V32Preview({ source }: { source: V32Source | null }) {
  const [metrics, setMetrics] = useState<MetricRow[] | null>(null);
  const [muni, setMuni] = useState(DEFAULT_MUNI);
  const [period, setPeriod] = useState<Period>(12);
  const [sel, setSel] = useState<IndicatorSelection>({ single: true, noncomp: true, repeat: true });
  const [result, setResult] = useState<V32Result | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [drill, setDrill] = useState<Drill | null>(null);
  const seq = useRef(0);
  const ctrl = useRef<AbortController | null>(null);

  useEffect(() => {
    ++seq.current;
    ctrl.current?.abort();
    setMetrics(null);
    setResult(null);
    setDrill(null);
    setError(null);
    setLoading(false);
    if (!source) return;
    const ac = new AbortController();
    source
      .loadMetrics(ac.signal)
      .then((m) => {
        if (ac.signal.aborted) return;
        setMetrics(m);
        const list = municipalitiesFromMetrics(m);
        if (!list.includes(DEFAULT_MUNI) && list[0]) setMuni(list[0]);
      })
      .catch((e) => {
        if (!ac.signal.aborted) setError(`Αποτυχία ανάκτησης δεικτών αναφοράς: ${e?.message ?? e}`);
      });
    return () => {
      ac.abort();
      ++seq.current;
      ctrl.current?.abort();
    };
  }, [source]);

  useEffect(() => () => ctrl.current?.abort(), []);

  if (!source) {
    return (
      <Shell>
        <div role="alert" className="panel">
          <h2 className="section-title">{NOT_CONFIGURED}</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Δεν πραγματοποιείται καμία ανάκτηση δεδομένων και δεν χρησιμοποιούνται εναλλακτικά ή παραγωγικά
            δεδομένα. Η προεπισκόπηση θα λειτουργήσει μόλις οριστεί το δημόσιο κλειδί της δοκιμαστικής βάσης.
          </p>
        </div>
      </Shell>
    );
  }

  const run = async () => {
    if (!hasSelectedIndicator(sel)) return;
    const id = ++seq.current;
    ctrl.current?.abort();
    const ac = new AbortController();
    ctrl.current = ac;
    const snap: V32Snapshot = { id, municipality: muni, period, scenario: FIXED_SCENARIO, view: FIXED_VIEW, selection: { ...sel } };
    setDrill(null);
    setLoading(true);
    setError(null);
    try {
      const [m, data] = await Promise.all([source.loadMetrics(ac.signal), source.loadDataset(ac.signal)]);
      if (ac.signal.aborted || id !== seq.current) return; // stale reply
      const r = buildV32Result(data, m, snap);
      setResult(r);
    } catch (e: unknown) {
      if (ac.signal.aborted || id !== seq.current) return;
      setResult(null);
      setError(`Σφάλμα ανάκτησης ή επικύρωσης δεδομένων: ${(e as Error)?.message ?? e}`);
    } finally {
      if (id === seq.current) setLoading(false);
    }
  };

  const munis = metrics ? municipalitiesFromMetrics(metrics) : [muni];

  return (
    <Shell>
      <section className="panel" aria-label="Επιλογές ανάλυσης">
        <h2 className="section-title">Επιλογές ανάλυσης</h2>
        <div className="mt-4 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          <label className="block">
            <span className="field-label">Δήμος</span>
            <select aria-label="Δήμος" className="field mt-1" value={muni} onChange={(e) => setMuni(e.target.value)}>
              {munis.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </label>
          <div>
            <span className="field-label">Χρονικό διάστημα (λήξη 31/03/2026)</span>
            <div className="mt-1 inline-flex overflow-hidden rounded-md border border-border">
              {([3, 6, 12] as Period[]).map((p) => (
                <button
                  key={p}
                  aria-pressed={period === p}
                  onClick={() => setPeriod(p)}
                  className={`px-4 py-2 text-sm ${period === p ? "bg-primary text-primary-foreground" : "bg-card text-foreground hover:bg-muted"}`}
                >
                  {p} μήνες
                </button>
              ))}
            </div>
          </div>
          <fieldset>
            <span className="field-label">Ενδείξεις</span>
            <div className="mt-1 space-y-1.5 text-sm">
              {IND_LABEL.map(([k, l]) => (
                <label key={k} className="flex items-center gap-2">
                  <input type="checkbox" className="accent-primary" checked={sel[k]} onChange={(e) => setSel({ ...sel, [k]: e.target.checked })} />
                  {l}
                </label>
              ))}
            </div>
          </fieldset>
        </div>
        <Button
          onClick={run}
          disabled={loading || !hasSelectedIndicator(sel)}
          className="mt-6 h-auto rounded-md bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground shadow-none hover:bg-primary hover:opacity-90 disabled:opacity-50"
        >
          {loading ? "Εκτέλεση…" : "Εκτέλεση"}
        </Button>
        {loading && (
          <p className="mt-3 text-sm text-muted-foreground" role="status">
            Ανάκτηση όλων των σελίδων και επικύρωση πλήρους συνόλου δεδομένων…
          </p>
        )}
        {!hasSelectedIndicator(sel) && (
          <p className="mt-3 text-sm text-muted-foreground">Επιλέξτε τουλάχιστον μία ένδειξη για να εκτελέσετε την ανάλυση.</p>
        )}
        {error && (
          <p role="alert" className="mt-3 text-sm text-destructive">
            {error}
          </p>
        )}
      </section>

      {result && <Results key={result.snapshot.id} r={result} onDrill={setDrill} />}

      {drill && <DrillModal key={`${result?.snapshot.id}-${drill.title}`} {...drill} onClose={() => setDrill(null)} />}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border bg-card">
        <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
          <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">
            Ερευνητικό πρωτότυπο
          </p>
          <h1 className="mt-2 font-serif text-3xl text-foreground sm:text-4xl">Διαφάνεια Δημοσίων Συμβάσεων</h1>
          <p className="mt-3 inline-block rounded-md border border-primary/40 bg-accent px-3 py-1.5 text-sm font-medium text-foreground">
            {CONDITIONAL_LABEL}
          </p>
        </div>
      </header>
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
        {children}
        <p className="border-t border-border pt-4 text-xs leading-relaxed text-muted-foreground">
          Οι μετρήσεις είναι ενδείξεις για περαιτέρω διερεύνηση, όχι απόδειξη διαφθοράς, παρατυπίας ή παράνομης
          συμπεριφοράς. Σύνολο δεδομένων: {V32_FINGERPRINT.version}.
        </p>
      </main>
    </div>
  );
}

function Results({ r, onDrill }: { r: V32Result; onDrill: (d: Drill) => void }) {
  const s = r.snapshot;
  const a = r.analysis;
  if (!r.reference.ok) {
    return (
      <section role="alert" className="panel border-destructive">
        <h2 className="section-title">Ασυμφωνία με τους δείκτες αναφοράς</h2>
        <p className="mt-2 text-sm text-destructive">
          {r.reference.found
            ? `Τα υπολογισμένα πεδία δεν συμφωνούν με την ελεγμένη αναφορά: ${r.reference.mismatches.join(", ")}.`
            : "Δεν βρέθηκε γραμμή αναφοράς για την επιλογή."}{" "}
          Το αποτέλεσμα δεν εμφανίζεται.
        </p>
      </section>
    );
  }
  const leaders = r.contractors.filter((c) => c.count === r.raw.i3_num).length;
  const followUps = r.linkedActs.filter((c) => c.kind === "followup_linked" || c.kind === "followup_title").length;
  const unresolved = r.linkedActs.filter((c) => c.kind === "unresolved").length;
  const actsLabel = "Μεταγενέστερες και αδιευκρίνιστες πράξεις";
  const actsBreakdown = `${followUps} ${followUps === 1 ? "μεταγενέστερη" : "μεταγενέστερες"} · ${unresolved} ${unresolved === 1 ? "αδιευκρίνιστη" : "αδιευκρίνιστες"}`;
  const drillBtn = (title: string, rows: V32Contract[], note?: string) => (
    <button className="link-btn" onClick={() => onDrill({ title, rows, note })} disabled={rows.length === 0}>
      {title} ({rows.length})
    </button>
  );
  return (
    <>
      <section className="panel" aria-label="Υποβληθείσα επιλογή">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h2 className="section-title">Αποτέλεσμα για την υποβληθείσα επιλογή</h2>
          <span className="rounded-md border border-primary/40 bg-accent px-2 py-1 text-xs font-medium">{CONDITIONAL_LABEL}</span>
        </div>
        <dl className="mt-3 grid gap-4 sm:grid-cols-3" data-testid="snapshot">
          <Stat label="Δήμος" value={s.municipality} />
          <Stat label="Περίοδος" value={`${s.period} μήνες · ${PERIOD_LABEL[s.period]}`} />
          <Stat label="Συμβάσεις αρχικού πληθυσμού" value={`N = ${a.totalContracts}`} />
          <Stat label="Δείκτες" value={IND_LABEL.filter(([k]) => s.selection[k]).map(([, l]) => l.split(/ [·–] /)[0]).join(" + ")} />
        </dl>
        <p className="mt-3 text-xs text-muted-foreground">
          Ημερομηνία αναφοράς: 31/03/2026. Ο χειρισμός ορισμένων ακυρωμένων πράξεων παραμένει υπό εξέταση.
        </p>
        {a.totalContracts === 0 && (
          <p className="mt-3 text-sm text-foreground">Δεν υπάρχουν συμβάσεις για αυτή την επιλογή· οι δείκτες είναι μη υπολογίσιμοι (όχι μηδέν).</p>
        )}
      </section>

      <ScoreCard r={r} />

      <div className="grid gap-6 md:grid-cols-3">
        {s.selection.single && (
          <div className="panel" data-testid="i1">
            <h3 className="section-title">Ι1 · Μία μόνο προσφορά</h3>
            <p className="mt-3 font-serif text-3xl">
              {a.singleBid.num}/{a.singleBid.den} <span className="text-lg text-muted-foreground">({pct(a.singleBid.num, a.singleBid.den)})</span>
            </p>
            <p className="mt-2 text-sm">
              Σε {a.singleBid.num} από τις {a.singleBid.den} αρχικές συμβάσεις ανταγωνιστικής διαδικασίας με γνωστό
              αριθμό προσφορών υποβλήθηκε μόνο μία προσφορά.
            </p>
            <p className="mt-2 text-sm text-muted-foreground">
              Ο Ι1 εξετάζει μόνο ανταγωνιστικές συμβάσεις στις οποίες γνωρίζουμε πόσες προσφορές υποβλήθηκαν.
              Δεν δείχνει από μόνος του ότι έγινε κάποια παρατυπία.
            </p>
            <I1Warning r={r} />
            <details className="mt-3 rounded-md border border-border bg-muted/30 px-3 py-2 text-sm">
              <summary className="cursor-pointer font-medium text-foreground">Γιατί δεν συμμετέχουν όλες οι συμβάσεις στον Ι1;</summary>
              <div className="mt-2 space-y-2 text-muted-foreground">
                <p>
                  <strong className="text-foreground">Εκτός πεδίου ({a.singleBid.outOfScope}):</strong> μη ανταγωνιστικές
                  συμβάσεις. Ο αριθμός προσφορών δεν εξετάζεται με αυτόν τον υποδείκτη σε αυτές τις διαδικασίες.
                </p>
                <p>
                  <strong className="text-foreground">Μη υπολογίσιμες ({a.singleBid.notComputable}):</strong> ανταγωνιστικές
                  συμβάσεις για τις οποίες δεν υπάρχει αξιοποιήσιμος αριθμός προσφορών.
                </p>
                <p>
                  <strong className="text-foreground">Άγνωστο είδος διαδικασίας ({a.nonCompetitive.unknown}):</strong> δεν
                  γνωρίζουμε αν η σύμβαση ανήκει στις ανταγωνιστικές διαδικασίες, επομένως δεν συμμετέχει στον Ι1.
                </p>
                <p>
                  Τελικά, από τις {r.coverage.i1.den} ανταγωνιστικές συμβάσεις, οι {r.coverage.i1.num} έχουν
                  αξιοποιήσιμα στοιχεία προσφορών και αποτελούν τη βάση του ποσοστού που εμφανίζεται παραπάνω.
                </p>
                {r.raw.proxy_n > 0 && (
                  <p>Εναλλακτική τιμή προσφορών υπό όρους: {r.raw.proxy_n} συμβάσεις, με ξεχωριστή επισήμανση στην αναλυτική προβολή.</p>
                )}
              </div>
            </details>
            <div className="mt-3 flex flex-col items-start gap-1">
              {drillBtn("Μία προσφορά", r.groups.i1Num)}
              {drillBtn("Συμβάσεις που υπολογίστηκαν", r.groups.i1Den)}
              {drillBtn("Μη υπολογίσιμες", r.groups.i1NonComputable)}
              {drillBtn("Με εναλλακτική τιμή προσφορών", r.groups.proxies, "Η εναλλακτική τιμή προέρχεται από άλλη πηγή του ΚΗΜΔΗΣ και ισχύει υπό όρους· οι αρχικά υποβληθείσες προσφορές εμφανίζονται χωριστά.")}
            </div>
          </div>
        )}
        {s.selection.noncomp && (
          <div className="panel" data-testid="i2">
            <h3 className="section-title">Ι2 · Μη ανταγωνιστικές</h3>
            <p className="mt-3 font-serif text-3xl">
              {a.nonCompetitive.num}/{a.nonCompetitive.den} <span className="text-lg text-muted-foreground">({pct(a.nonCompetitive.num, a.nonCompetitive.den)})</span>
            </p>
            <p className="mt-2 text-sm">
              {a.nonCompetitive.num} από τις {a.nonCompetitive.den} συμβάσεις με γνωστό είδος διαδικασίας ταξινομήθηκαν ως μη
              ανταγωνιστικές, σύμφωνα με την καταχωρισμένη διαδικασία ανάθεσης.
            </p>
            <p className="mt-1 text-sm">
              Η χρήση μη ανταγωνιστικής διαδικασίας δεν συνεπάγεται από μόνη της παρατυπία ή παρανομία.
            </p>
            <details className="mt-3 rounded-md border border-border bg-muted/30 px-3 py-2 text-sm">
              <summary className="cursor-pointer font-medium text-foreground">Ποιες συμβάσεις μετρούν στον Ι2;</summary>
              <p className="mt-2 text-muted-foreground">
                Μετρούν οι {r.coverage.i2.num} από τις {r.coverage.i2.den} αρχικές συμβάσεις με γνωστό είδος διαδικασίας.
                Οι {a.nonCompetitive.unknown} συμβάσεις με άγνωστο είδος διαδικασίας δεν μπαίνουν στον υπολογισμό,
                επειδή δεν μπορούν να ταξινομηθούν με ασφάλεια ως ανταγωνιστικές ή μη ανταγωνιστικές.
              </p>
            </details>
            <div className="mt-3 flex flex-col items-start gap-1">
              {drillBtn("Μη ανταγωνιστικές", r.groups.i2Num)}
              {drillBtn("Άγνωστη διαδικασία", r.groups.i2Unknown)}
            </div>
          </div>
        )}
        {s.selection.repeat && (
          <div className="panel" data-testid="i3">
            <h3 className="section-title">Ι3 – Συγκέντρωση αναθέσεων στον συχνότερο ανάδοχο</h3>
            <p className="mt-3 font-serif text-3xl">
              {r.raw.i3_num}/{r.raw.i3_den} <span className="text-lg text-muted-foreground">({pct(r.raw.i3_num, r.raw.i3_den)})</span>
            </p>
            <p className="mt-2 text-sm">
              {leaders > 1 ? (
                <>Στην πρώτη θέση ισοβαθμούν {leaders} ανάδοχοι με {r.raw.i3_num} από τις {r.raw.i3_den} συμβάσεις της περιόδου ο καθένας.</>
              ) : (
                <>Ο συχνότερος ανάδοχος{r.contractors[0] ? ` (${r.contractors[0].names[0] ?? "χωρίς όνομα"})` : ""} έλαβε {r.raw.i3_num} από τις {r.raw.i3_den} συμβάσεις της περιόδου.</>
              )}
            </p>
            <p className="mt-2 text-sm text-muted-foreground">
              Ο Ι3 δείχνει τη συγκέντρωση του πλήθους συμβάσεων σε έναν ανάδοχο, όχι το μερίδιό του στα συνολικά ποσά.
              Η συγκέντρωση δεν αποδεικνύει από μόνη της παρατυπία.
            </p>
            <details className="mt-3 rounded-md border border-border bg-muted/30 px-3 py-2 text-sm">
              <summary className="cursor-pointer font-medium text-foreground">Ποια είναι η βάση υπολογισμού του Ι3;</summary>
              <p className="mt-2 text-muted-foreground">
                Το ποσοστό υπολογίζεται επί όλων των {r.coverage.i3.den} αρχικών συμβάσεων της επιλογής.
                Αναγνωρίσιμος ανάδοχος υπάρχει σε {r.coverage.i3.num} από αυτές.
                Οι υπόλοιπες παραμένουν στο συνολικό πλήθος, αλλά δεν αποδίδονται σε συγκεκριμένο ανάδοχο.
              </p>
            </details>
          </div>
        )}
      </div>

      <section className="panel">
        <h2 className="section-title">Ποσά (χωριστά, όχι πραγματική δαπάνη)</h2>
        <dl className="mt-3 grid gap-4 sm:grid-cols-3 text-sm">
          <Stat label="Αρχική συμβατική αξία" value={eur(r.amounts.contractValue)} sub={`Κάλυψη ${r.amounts.contractValueKnown}/${a.totalContracts}· άγνωστες: ${r.amounts.contractValueMissing}`} />
          <Stat label="Κατανεμητέα αξία αναδόχων" value={eur(r.amounts.allocatable)} sub={`Κάλυψη ${r.amounts.allocatableKnownRows}/${r.amounts.contractorRows} γραμμές αναδόχων· κενή = άγνωστη`} />
          <Stat label={actsLabel} value={actsBreakdown} sub="Οι αξίες τους δεν προστίθενται ως επιπλέον δαπάνη" />
        </dl>
        <p className="mt-3 text-xs text-muted-foreground">
          Τα αθροίσματα δεν αποτελούν πραγματική δαπάνη και η διαφορά τους δεν ερμηνεύεται ως αύξηση.
        </p>
      </section>

      <ContractorTable r={r} onDrill={onDrill} />

      <section className="panel">
        <h2 className="section-title">Πληθυσμός και εγγραφές</h2>
        <div className="mt-3 flex flex-col items-start gap-1">
          {drillBtn("Όλες οι συμβάσεις του πληθυσμού", r.groups.all)}
          {drillBtn("Εκκρεμείς χειροκίνητες επισκοπήσεις", r.groups.pending, "Διατηρούνται υπό επιφύλαξη: ακυρώσεις και πολυτμηματικές με εκκρεμή απόφαση.")}
          {drillBtn(`${actsLabel} της περιόδου`, r.linkedActs, `${actsBreakdown}. Οι πράξεις αυτές δεν μετρώνται ως αρχικές αναθέσεις.`)}
        </div>
        <p className="mt-4 text-sm">
          Πέρα από τις μεταγενέστερες πράξεις που είχαν ήδη αναγνωριστεί από τα δεδομένα του ΚΗΜΔΗΣ, ο στοχευμένος
          έλεγχος εντόπισε {r.exclusions.length} επιπλέον καταχωρίσεις που προτείνεται να μην υπολογίζονται ως
          ανεξάρτητες αρχικές αναθέσεις. Πρόκειται για παρατάσεις ή επιμέρους/εκτελεστικές συμβάσεις. Οι εγγραφές
          διατηρούνται στο αρχικό σύνολο δεδομένων και οι εξαιρέσεις εφαρμόζονται μόνο στο διορθωμένο ερευνητικό
          σενάριο.
        </p>
        <details className="mt-2">
          <summary className="link-btn cursor-pointer">Προβολή εξαιρέσεων ({r.exclusions.length})</summary>
          <div className="mt-3 overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>ΑΔΑΜ</th>
                  <th>Τύπος πράξης</th>
                  <th>Αιτιολογία</th>
                </tr>
              </thead>
              <tbody>
                {r.exclusions.map(({ c }) => (
                  <tr key={c.adam}>
                    <td className="whitespace-nowrap tabular-nums">{withAdamLinks(c.adam)}</td>
                    <td className="text-xs">{CATEGORY[c.category] ?? "Υπό επισκόπηση"}</td>
                    <td className="text-xs">{withAdamLinks(plainReason(c.reason) || "Προτείνεται εξαίρεση από τις αρχικές αναθέσεις.")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </section>

      <p className="text-xs leading-relaxed text-muted-foreground">
        Η ανάλυση βασίζεται σε ερευνητικό σύνολο δεδομένων του ΚΗΜΔΗΣ, στο οποίο έχουν εφαρμοστεί τεκμηριωμένοι
        κανόνες διαχωρισμού αρχικών συμβάσεων και μεταγενέστερων πράξεων. Ορισμένες περιπτώσεις παραμένουν υπό
        διερεύνηση.
      </p>
    </>
  );
}

// Presentation-only diagnostic warnings for I1; the indicator computation is unchanged.
function I1Warning({ r }: { r: V32Result }) {
  const den = r.analysis.singleBid.den;
  const cov = r.coverage.i1;
  const covPct = cov.den > 0 ? cov.num / cov.den : null;
  const limited = covPct !== null && covPct < 0.5;
  const small = den >= 1 && den <= 9;
  if (!limited && !small) return null;
  const coverageText = `ο υποδείκτης υπολογίζεται από ${cov.num} από τις ${cov.den} ανταγωνιστικές συμβάσεις (${fmt(100 * (covPct ?? 0), 1)}%)`;
  const text = limited && small
    ? `Περιορισμένη κάλυψη δεδομένων: ${coverageText}. Το αποτέλεσμα βασίζεται σε μικρό αριθμό παρατηρήσεων και χρειάζεται ιδιαίτερη προσοχή στην ερμηνεία του.`
    : limited
      ? `Περιορισμένη κάλυψη δεδομένων: ${coverageText}.`
      : `Μικρό δείγμα συμβάσεων: ο υποδείκτης υπολογίζεται από ${den} συμβάσεις· χρειάζεται ιδιαίτερη προσοχή στην ερμηνεία του.`;
  return (
    <p role="alert" data-testid="i1-warning" className="mt-2 rounded-md border border-primary/40 bg-accent px-3 py-2 text-sm">
      {text}
    </p>
  );
}

function ScoreCard({ r }: { r: V32Result }) {
  const sc = r.score;
  return (
    <section className="panel" aria-labelledby="v32-score">
      <h2 id="v32-score" className="section-title">Συγκεντρωτικός βαθμός Β (πειραματικός)</h2>
      {sc.value === null ? (
        <div className="mt-3 text-sm" data-testid="score-null">
          <p>Δεν μπορεί να υπολογιστεί (δεν σημαίνει μηδέν)</p>
          {sc.missing.map((m) => (
            <p key={m} className="mt-1 text-muted-foreground">{m}</p>
          ))}
        </div>
      ) : (
        <p className="mt-3 font-serif text-4xl" data-testid="aggregate-score" data-exact={String(sc.value)}>
          {fmt(sc.value, 2)}
          <span className="text-xl text-muted-foreground"> /100</span>
        </p>
      )}
      <dl className="mt-3 space-y-1 text-sm">
        {sc.indicators.map((i) => (
          <div key={i.key} className="flex flex-wrap justify-between gap-x-4">
            <dt>{i.name}</dt>
            <dd className="tabular-nums text-muted-foreground">
              {i.value === null ? "Μη υπολογίσιμος" : `${fmt(i.value)} /100`} · Βάρος {fmt(i.weight, 1)}%
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-sm leading-relaxed">
        <strong>Πώς προκύπτει ο Β:</strong> Είναι ο απλός μέσος όρος των επιλεγμένων υποδεικτών. Κάθε επιλεγμένος
        υποδείκτης έχει την ίδια βαρύτητα και, αν κάποιος δεν μπορεί να υπολογιστεί, δεν εμφανίζεται συνολικός βαθμός.
      </p>
      <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
        Οι υποδείκτες εξετάζουν διαφορετικά χαρακτηριστικά και μπορεί να βασίζονται σε διαφορετικά σύνολα συμβάσεων.
        Ο Β βοηθά στη συνοπτική ανάγνωση των αποτελεσμάτων· δεν είναι πιθανότητα διαφθοράς ή απόδειξη παρατυπίας.
      </p>
    </section>
  );
}

function ContractorTable({ r, onDrill }: { r: V32Result; onDrill: (d: Drill) => void }) {
  const [page, setPage] = useState(0);
  const [sort, setSort] = useState<ContractorSort>("default");
  const [direction, setDirection] = useState<"asc" | "desc">("desc");
  const [selected, setSelected] = useState<string | null>(null);
  const size = 15;
  const details = r.contractorDetails;
  const sorted = sortContractors(r.contractors, details.byKey, sort, direction);
  const pages = Math.max(1, Math.ceil(sorted.length / size));
  const byAdam = new Map(r.contracts.map((c) => [c.adam, c]));
  const selectedContractor = r.contractors.find((c) => c.key === selected);
  const selectedDetail = selected ? details.byKey.get(selected) : undefined;
  const changePage = (n: number) => { setPage(n); setSelected(null); };
  const displayAmount = (value: number | null | undefined) => value == null ? "Μη διαθέσιμο" : eur(value);
  return (
    <section className="panel" aria-label="Ανάδοχοι">
      <h2 className="section-title">Όλοι οι ανάδοχοι ({r.contractors.length})</h2>
      <p className="mt-1 text-xs text-muted-foreground">
        Διακριτά ΑΔΑΜ ανά κλειδί αναδόχου στον ίδιο αρχικό πληθυσμό. Τα μερίδια πλήθους μπορεί να αθροίζουν πάνω από 100% λόγω
        πολλαπλών αναδόχων ανά σύμβαση.
        {r.blankKeyRows > 0 && ` Γραμμές χωρίς κλειδί: ${r.blankKeyRows}.`}
      </p>
      <p className="mt-2 text-sm leading-relaxed">
        Οι πρόσθετες μετρήσεις βοηθούν στην επιλογή συμβάσεων για περαιτέρω έλεγχο με βάση το πλήθος, την αξία και το αντικείμενό τους.
        Δεν αποτελούν δείκτη κινδύνου αναδόχου ούτε τεκμήριο παρατυπίας.
      </p>
      <p className="mt-2 text-xs text-muted-foreground">
        Γνωστή κατανεμητέα αξία στους αναγνωρισμένους αναδόχους: {displayAmount(details.totalKnown)} · κάλυψη {details.knownPairs}/{details.totalPairs} διακριτών ζευγών αναδόχου–ΑΔΑΜ.
        Η μέση αξία αφορά μόνο συμβάσεις με γνωστή κατανεμητέα αξία. Το μερίδιο αξίας χρησιμοποιεί το παραπάνω σύνολο γνωστών αξιών (χωρίς ΦΠΑ), όχι πραγματική δαπάνη.
        Επαναλαμβανόμενες ίδιες τιμές ανά ζεύγος υπολογίζονται μία φορά· ασύμβατες τιμές παραμένουν άγνωστες.
      </p>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-sm">
          Ταξινόμηση αναδόχων
          <select className="rounded border border-border bg-background px-2 py-1" value={sort}
            onChange={(e) => { setSort(e.target.value as ContractorSort); changePage(0); }}>
            <option value="default">Αρχική σειρά</option>
            <option value="count">Πλήθος / ποσοστό συμβάσεων</option>
            <option value="total">Συνολική γνωστή κατανεμητέα αξία</option>
            <option value="average">Μέση κατανεμητέα αξία</option>
            <option value="share">Μερίδιο κατανεμητέας αξίας</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Σειρά
          <select className="rounded border border-border bg-background px-2 py-1" value={direction} disabled={sort === "default"}
            onChange={(e) => { setDirection(e.target.value as "asc" | "desc"); changePage(0); }}>
            <option value="desc">Φθίνουσα</option>
            <option value="asc">Αύξουσα</option>
          </select>
        </label>
      </div>
      <div className="mt-3 overflow-x-auto">
        <table className="data-table">
          <thead>
            <tr>
              <th>Ανάδοχος</th>
              <th>ΑΦΜ</th>
              <th className="text-right">Συμβάσεις</th>
              <th className="text-right">% επί N</th>
              <th className="text-right">Κατανεμητέα αξία</th>
              <th className="text-right">Μέση κατανεμητέα αξία</th>
              <th className="text-right">Μερίδιο αξίας</th>
              <th>Κάλυψη αξίας</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {sorted.slice(page * size, page * size + size).map((c) => {
              const d = details.byKey.get(c.key);
              return (
                <tr key={c.key}>
                  <td>{c.names[0] || "Χωρίς όνομα"}</td>
                  <td className="tabular-nums">{[...new Set(c.vats.map((vat) => vat.trim()).filter(Boolean))].join(", ") || "—"}</td>
                  <td className="text-right tabular-nums">{c.count}</td>
                  <td className="text-right tabular-nums">{pct(c.count, r.analysis.totalContracts)}</td>
                  <td className="text-right tabular-nums">{displayAmount(d?.total)}</td>
                  <td className="text-right tabular-nums">{displayAmount(d?.average)}</td>
                  <td className="text-right tabular-nums">{d?.share == null ? "Μη διαθέσιμο" : `${fmt(d.share, 2)}%`}</td>
                  <td className="tabular-nums">
                    {d ? `${d.known}/${d.count}` : "—"}
                    {d && d.known < d.count && <span className="block text-xs text-muted-foreground">Μερική ή ελλιπής κάλυψη</span>}
                  </td>
                  <td>
                    <div className="flex flex-col items-start gap-1">
                      <button className="link-btn" onClick={() =>
                        onDrill({ title: `Συμβάσεις: ${c.names[0] ?? c.key}`, rows: c.contracts.map((a) => byAdam.get(a)).filter((x): x is V32Contract => !!x) })}>
                        Συμβάσεις
                      </button>
                      <button className="link-btn" aria-expanded={selected === c.key}
                        onClick={() => setSelected(selected === c.key ? null : c.key)}>
                        Ανάλυση ανά CPV
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Pager page={page} pages={pages} setPage={changePage} total={sorted.length} label="Σελίδα αναδόχων" />
      {selectedDetail && selectedContractor && (
        <section className="mt-4 rounded-md border border-border p-3" aria-label="Ανάλυση ανά CPV">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-medium">Ανάλυση ανά CPV: {selectedContractor.names[0] ?? selectedContractor.key}</h3>
            <button className="link-btn" onClick={() => setSelected(null)}>Κλείσιμο ανάλυσης</button>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Ευρείες κατηγορίες (δύο πρώτα ψηφία CPV). Οι περιγραφές είναι συνοπτικές.
            Κάθε σύμβαση μετρά μία φορά. Συμβάσεις με διαφορετικές κατηγορίες εμφανίζονται χωριστά χωρίς επιμερισμό της αξίας τους.
            Οι αξίες είναι οι γνωστές κατανεμητέες αξίες του συγκεκριμένου αναδόχου, χωρίς ΦΠΑ.
            {" "}<a className="link-btn" href="https://eur-lex.europa.eu/legal-content/EL/TXT/?uri=CELEX:32008R0213" target="_blank" rel="noopener noreferrer">Κοινό λεξιλόγιο CPV</a>.
          </p>
          <div className="mt-2 overflow-x-auto">
            <table className="data-table">
              <thead><tr>
                <th>Κατηγορία CPV</th><th>Περιγραφή</th>
                <th className="text-right">Συμβάσεις</th><th className="text-right">% συμβάσεων αναδόχου</th>
                <th className="text-right">Γνωστή κατανεμητέα αξία</th><th>Κάλυψη αξίας</th>
              </tr></thead>
              <tbody>
                {selectedDetail.groups.map((g) => (
                  <tr key={g.key}>
                    <td>{/^\d{2}$/.test(g.key) ? g.key : "—"}</td>
                    <td>{g.label}</td><td className="text-right">{g.count}</td>
                    <td className="text-right">{pct(g.count, selectedDetail.count)}</td>
                    <td className="text-right">{displayAmount(g.value)}</td><td>{g.known}/{g.count}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr>
                <td colSpan={2}>Σύνολο</td><td className="text-right">{selectedDetail.count}</td>
                <td className="text-right">{pct(selectedDetail.count, selectedDetail.count)}</td>
                <td className="text-right">{displayAmount(selectedDetail.total)}</td><td>{selectedDetail.known}/{selectedDetail.count}</td>
              </tr></tfoot>
            </table>
          </div>
          {selectedDetail.ambiguous > 0 && <p className="mt-2 text-xs text-muted-foreground">
            Ασυμφωνία επαναλαμβανόμενων τιμών σε {selectedDetail.ambiguous} συμβάσεις· η αξία τους δεν προσμετρήθηκε.
          </p>}
        </section>
      )}
    </section>
  );
}

function Pager({ page, pages, setPage, total, label }: { page: number; pages: number; setPage: (n: number) => void; total: number; label: string }) {
  return (
    <div className="mt-3 flex items-center justify-between text-sm text-muted-foreground">
      <span>Σύνολο: {total}</span>
      <div className="flex items-center gap-2">
        <button className="link-btn" disabled={page === 0} onClick={() => setPage(page - 1)}>‹ Προηγούμενη</button>
        <span aria-label={label}>{page + 1} / {pages}</span>
        <button className="link-btn" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>Επόμενη ›</button>
      </div>
    </div>
  );
}

function BidCell({ c }: { c: V32Contract }) {
  return (
    <div className="text-xs">
      <div>Υποβληθείσες: {c.rawBids || "άγνωστο"}</div>
      {c.bidSource === "conditional_api_proxy" && (
        <div>
          Εναλλακτική τιμή: {c.effectiveBids ?? "—"}
          <span className="ml-1 rounded border border-primary/40 bg-accent px-1">υπό όρους</span>
        </div>
      )}
    </div>
  );
}

function DrillModal({ title, rows, note, onClose }: Drill & { onClose: () => void }) {
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  const size = 20;
  const pages = Math.max(1, Math.ceil(rows.length / size));
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/40 p-4" onClick={onClose}>
      <div role="dialog" aria-label={title} className="max-h-[90vh] w-full max-w-6xl overflow-auto rounded-lg bg-card p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="font-serif text-xl">{title}</h3>
            <p className="text-xs text-muted-foreground">{CONDITIONAL_LABEL}{note ? ` · ${note}` : ""}</p>
          </div>
          <button className="link-btn" onClick={onClose}>Κλείσιμο ✕</button>
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>ΑΔΑΜ</th>
                <th>Τίτλος</th>
                <th>Ημ/νία</th>
                <th>Διαδικασία</th>
                <th>Προσφορές</th>
                <th>CPV</th>
                <th className="text-right">Αρχική συμβατική αξία</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.slice(page * size, page * size + size).map((c) => (
                <Fragment key={c.adam}>
                  <tr>
                    <td className="whitespace-nowrap tabular-nums">{withAdamLinks(c.adam)}</td>
                    <td className="min-w-56">{withAdamLinks(c.title || "—")}</td>
                    <td className="whitespace-nowrap">
                      {isoDate(c.displayDate)}
                    </td>
                    <td className="text-xs">{c.procedureName || "—"}<div className="text-muted-foreground">{c.competitionClass || "άγνωστη"}</div></td>
                    <td><BidCell c={c} /></td>
                    <td className="min-w-40 text-xs">{c.cpvCodes || "—"}<div className="text-muted-foreground">{c.cpvDescriptions}</div></td>
                    <td className="whitespace-nowrap text-right tabular-nums">{eur(c.contractValue)}</td>
                    <td><button className="link-btn" onClick={() => setOpen(open === c.adam ? null : c.adam)}>Λεπτομέρειες</button></td>
                  </tr>
                  {open === c.adam && (
                    <tr key={`${c.adam}-d`}>
                      <td colSpan={8} className="bg-muted text-xs">
                        <Details c={c} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
        <Pager page={page} pages={pages} setPage={setPage} total={rows.length} label="Σελίδα συμβάσεων" />
      </div>
    </div>
  );
}

const DECISION: Record<string, string> = {
  exclude_proposed: "Προτείνεται εξαίρεση",
  retain_candidate: "Διατηρείται ως αρχική σύμβαση",
  pending_retain: "Διατηρείται προσωρινά, εκκρεμεί απόφαση",
};
const CATEGORY: Record<string, string> = {
  calloff: "Εκτελεστική σύμβαση",
  extension: "Παράταση",
  candidate_original: "Πιθανή αρχική σύμβαση",
  multilot_pending: "Πολυτμηματική, υπό επισκόπηση",
  cancelled_pending: "Πιθανή ακύρωση, υπό επισκόπηση",
};
const KIND: Record<string, string> = {
  original_metadata: "Αρχική σύμβαση",
  followup_linked: "Μεταγενέστερη πράξη με τεκμηριωμένη σύνδεση",
  followup_title: "Πιθανή μεταγενέστερη πράξη (υπό επισκόπηση)",
  unresolved: "Αδιευκρίνιστη πράξη",
};

function Details({ c }: { c: V32Contract }) {
  return (
    <div className="space-y-2 p-2" data-testid="contract-details">
      {c.bidSource === "conditional_api_proxy" && (
        <p>
          <strong>Εναλλακτική τιμή προσφορών (υπό όρους):</strong> {c.proxyBids} από άλλη πηγή του ΚΗΜΔΗΣ. Δεν είναι η αρχικά
          δηλωμένη τιμή· οι υποβληθείσες προσφορές παραμένουν «{c.rawBids || "άγνωστο"}».
        </p>
      )}
      {c.decision && (
        <p>
          <strong>Χειροκίνητος έλεγχος:</strong> {DECISION[c.decision] ?? "Υπό επισκόπηση"}
          {c.category && <> · {CATEGORY[c.category] ?? "Υπό επισκόπηση"}</>}
          {plainReason(c.reason) && <> · Αιτιολογία: {withAdamLinks(plainReason(c.reason))}</>}
        </p>
      )}
      <p><strong>Είδος πράξης:</strong> {KIND[c.kind] ?? "Άγνωστο"}</p>
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div>
      <dt className="field-label">{label}</dt>
      <dd className="mt-1 text-lg">{value}</dd>
      {sub && <dd className="text-xs text-muted-foreground">{sub}</dd>}
    </div>
  );
}
