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

export const SCENARIO_LABEL: Record<Scenario, string> = {
  original_v3: "Αρχικό v3 (χωρίς διορθώσεις)",
  corrected_no_proxy: "Διορθωμένο — χωρίς εναλλακτικές τιμές προσφορών",
  corrected_eligible_proxy: "Διορθωμένο, με εναλλακτικές τιμές προσφορών όπου επιτρέπεται",
};
export const VIEW_LABEL: Record<View, string> = {
  historical_2026_03_31: "Ιστορική όψη 31/03/2026",
  corrected_review_2026_10_23: "Διορθωμένη επισκόπηση 23/10/2026",
};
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

type Drill = { title: string; rows: V32Contract[]; note?: string | undefined };

export function V32Preview({ source }: { source: V32Source | null }) {
  const [metrics, setMetrics] = useState<MetricRow[] | null>(null);
  const [muni, setMuni] = useState(DEFAULT_MUNI);
  const [period, setPeriod] = useState<Period>(12);
  const [scenario, setScenario] = useState<Scenario>("corrected_no_proxy");
  const [view, setView] = useState<View>("historical_2026_03_31");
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
    const snap: V32Snapshot = { id, municipality: muni, period, scenario, view, selection: { ...sel } };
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
          <label className="block">
            <span className="field-label">Σενάριο</span>
            <select aria-label="Σενάριο" className="field mt-1" value={scenario} onChange={(e) => setScenario(e.target.value as Scenario)}>
              {(Object.keys(SCENARIO_LABEL) as Scenario[]).map((s) => (
                <option key={s} value={s}>
                  {SCENARIO_LABEL[s]}
                  {s === "corrected_no_proxy" ? " (προεπιλογή)" : ""}
                </option>
              ))}
            </select>
          </label>
        </div>
        <details className="mt-4">
          <summary className="cursor-pointer text-sm text-muted-foreground">Προχωρημένες επιλογές</summary>
          <label className="mt-2 block max-w-sm">
            <span className="field-label">Χρονική όψη</span>
            <select aria-label="Χρονική όψη" className="field mt-1" value={view} onChange={(e) => setView(e.target.value as View)}>
              {(Object.keys(VIEW_LABEL) as View[]).map((v) => (
                <option key={v} value={v}>
                  {VIEW_LABEL[v]}
                  {v === "historical_2026_03_31" ? " (προεπιλογή)" : ""}
                </option>
              ))}
            </select>
          </label>
        </details>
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
            Ερευνητικό πρωτότυπο · Δοκιμαστική έκδοση v3.2
          </p>
          <h1 className="mt-2 font-serif text-3xl text-foreground sm:text-4xl">Διαφάνεια Δημοσίων Συμβάσεων — Δοκιμαστική έκδοση v3.2</h1>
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
          <Stat label="Σενάριο" value={SCENARIO_LABEL[s.scenario]} />
          <Stat label="Χρονική όψη" value={VIEW_LABEL[s.view]} />
          <Stat label="Δείκτες" value={IND_LABEL.filter(([k]) => s.selection[k]).map(([, l]) => l.split(/ [·–] /)[0]).join(" + ")} />
        </dl>
        <p className="mt-3 text-xs text-muted-foreground">
          Οι δύο χρονικές όψεις δίνουν προσωρινά ίδιους αριθμούς επειδή η πολιτική για τις ακυρώσεις εκκρεμεί
          (3 ακυρώσεις και 8 πολυτμηματικές υπό επισκόπηση), όχι επειδή αγνοούνται οι ημερομηνίες.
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
              Σε {a.singleBid.num} από τις {a.singleBid.den} ανταγωνιστικές διαδικασίες με γνωστό αριθμό προσφορών υποβλήθηκε μόνο μία προσφορά.
            </p>
            <ul className="mt-2 space-y-0.5 text-xs text-muted-foreground">
              <li>Γνωστός αριθμός προσφορών σε {r.coverage.i1.num} από {r.coverage.i1.den} ανταγωνιστικές διαδικασίες</li>
              <li>Ανταγωνιστικές χωρίς αξιοποιήσιμο αριθμό προσφορών: {a.singleBid.notComputable}</li>
              <li>Μη ανταγωνιστικές (δεν εξετάζονται εδώ): {a.singleBid.outOfScope}</li>
              <li>Άγνωστο είδος διαδικασίας: {a.nonCompetitive.unknown}</li>
              {r.raw.proxy_n > 0 && <li>Με εναλλακτική τιμή προσφορών (υπό όρους): {r.raw.proxy_n}</li>}
            </ul>
            <div className="mt-3 flex flex-col items-start gap-1">
              {drillBtn("Μία προσφορά", r.groups.i1Num)}
              {drillBtn("Παρονομαστής Ι1", r.groups.i1Den)}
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
              {a.nonCompetitive.num} από τις {a.nonCompetitive.den} συμβάσεις με γνωστό είδος διαδικασίας ανατέθηκαν χωρίς ανοιχτό ανταγωνισμό.
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Γνωστό είδος διαδικασίας σε {r.coverage.i2.num} από {r.coverage.i2.den}· άγνωστο σε {a.nonCompetitive.unknown} (δεν μετρώνται).
            </p>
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
              Ο συχνότερος ανάδοχος{r.contractors[0] ? ` (${r.contractors[0].names[0] ?? "χωρίς όνομα"})` : ""} έλαβε {r.raw.i3_num} από τις {r.raw.i3_den} συμβάσεις της περιόδου.
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Γνωστός ανάδοχος σε {r.coverage.i3.num} από {r.coverage.i3.den} συμβάσεις.
            </p>
          </div>
        )}
      </div>

      <section className="panel">
        <h2 className="section-title">Ποσά (χωριστά, όχι πραγματική δαπάνη)</h2>
        <dl className="mt-3 grid gap-4 sm:grid-cols-3 text-sm">
          <Stat label="Αρχική συμβατική αξία" value={eur(r.amounts.contractValue)} sub={`Κάλυψη ${r.amounts.contractValueKnown}/${a.totalContracts}· άγνωστες: ${r.amounts.contractValueMissing}`} />
          <Stat label="Κατανεμητέα αξία αναδόχων" value={eur(r.amounts.allocatable)} sub={`Κάλυψη ${r.amounts.allocatableKnownRows}/${r.amounts.contractorRows} γραμμές αναδόχων· κενή = άγνωστη`} />
          <Stat label="Σχετικές μεταγενέστερες πράξεις" value={`${r.amounts.followUpCount} πράξεις`} sub="Οι αξίες τους δεν προστίθενται ως επιπλέον δαπάνη" />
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
          {drillBtn("Μεταγενέστερες πράξεις της περιόδου", r.linkedActs, "Πράξεις που δεν μετρώνται ως αρχικές αναθέσεις.")}
        </div>
      </section>

      <RelatedActs r={r} onDrill={onDrill} />

      <section className="panel" aria-label="Προτεινόμενες εξαιρέσεις">
        <h2 className="section-title">Προτεινόμενες εξαιρέσεις ({r.exclusions.length})</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Χωριστή λίστα· δεν περιλαμβάνονται στον αναλυτικό πληθυσμό των διορθωμένων σεναρίων (στο Αρχικό v3 περιλαμβάνονται). Πρόταση, όχι οριστική απόφαση.
        </p>
        <div className="mt-3 overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>ΑΔΑΜ</th>
                <th>Δήμος / ημ/νία</th>
                <th>Αιτιολογία</th>
                <th>Προέλευση</th>
                <th>Στην επιλογή</th>
              </tr>
            </thead>
            <tbody>
              {r.exclusions.map(({ c, inSelection, included }) => (
                <tr key={c.adam}>
                  <td className="whitespace-nowrap tabular-nums">{c.adam}</td>
                  <td className="text-xs">{c.record["municipality"]}<br />{isoDate(c.displayDate)}</td>
                  <td className="text-xs">{c.reason}</td>
                  <td className="text-xs text-muted-foreground">{c.source}<br />{c.evidence}</td>
                  <td className="text-xs">{inSelection ? (included ? "Ναι· περιλαμβάνεται (Αρχικό v3)" : "Ναι· εξαιρείται") : "Όχι"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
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
      <p className="mt-3 text-xs text-muted-foreground">
        Ίσα βάρη μεταξύ των επιλεγμένων δεικτών· αν λείπει έστω ένας, ο βαθμός δεν υπολογίζεται. Δεν αποτελεί πιθανότητα διαφθοράς.
      </p>
    </section>
  );
}

function ContractorTable({ r, onDrill }: { r: V32Result; onDrill: (d: Drill) => void }) {
  const [page, setPage] = useState(0);
  const size = 15;
  const pages = Math.max(1, Math.ceil(r.contractors.length / size));
  const byAdam = new Map(r.contracts.map((c) => [c.adam, c]));
  return (
    <section className="panel" aria-label="Ανάδοχοι">
      <h2 className="section-title">Όλοι οι ανάδοχοι ({r.contractors.length})</h2>
      <p className="mt-1 text-xs text-muted-foreground">
        Διακριτά ΑΔΑΜ ανά κλειδί αναδόχου στον ίδιο αρχικό πληθυσμό. Τα μερίδια μπορεί να αθροίζουν πάνω από 100% λόγω
        πολλαπλών αναδόχων ανά σύμβαση.
        {r.blankKeyRows > 0 && ` Γραμμές χωρίς κλειδί: ${r.blankKeyRows}.`}
      </p>
      <div className="mt-3 overflow-x-auto">
        <table className="data-table">
          <thead>
            <tr>
              <th>Ανάδοχος</th>
              <th>ΑΦΜ</th>
              <th className="text-right">Συμβάσεις</th>
              <th className="text-right">% επί N</th>
                            <th className="text-right">Κατανεμητέα αξία</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {r.contractors.slice(page * size, page * size + size).map((c) => (
              <tr key={c.key}>
                <td>{c.names[0] || "Χωρίς όνομα"}</td>
                <td className="tabular-nums">{c.vats.join(", ") || "—"}</td>
                <td className="text-right tabular-nums">{c.count}</td>
                <td className="text-right tabular-nums">{pct(c.count, r.analysis.totalContracts)}</td>
                                <td className="text-right tabular-nums">{eur(c.allocatable)}</td>
                <td>
                  <button
                    className="link-btn"
                    onClick={() =>
                      onDrill({ title: `Συμβάσεις: ${c.names[0] ?? c.key}`, rows: c.contracts.map((a) => byAdam.get(a)).filter((x): x is V32Contract => !!x) })
                    }
                  >
                    Συμβάσεις
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pager page={page} pages={pages} setPage={setPage} total={r.contractors.length} label="Σελίδα αναδόχων" />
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
                    <td className="whitespace-nowrap tabular-nums">{c.adam}</td>
                    <td className="min-w-56">{c.title || "—"}</td>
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
  unresolved: "Είδος άγνωστο",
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
          {c.reason && <> · Αιτιολογία: {c.reason}</>}
          {c.source && <> · Πηγή: {c.source}</>}
        </p>
      )}
      <p><strong>Είδος πράξης:</strong> {KIND[c.kind] ?? "Άγνωστο"}{c.root && c.root !== c.adam && <> · Αρχική σύμβαση: {c.root}</>}</p>
    </div>
  );
}

function RelatedActs({ r, onDrill }: { r: V32Result; onDrill: (d: Drill) => void }) {
  const { groups, unlinked } = groupRelatedActs(r.contracts, r.linkedActs);
  if (!groups.length && !unlinked.length) return null;
  return (
    <section className="panel" aria-label="Σχετικές πράξεις">
      <h2 className="section-title">Σχετικές πράξεις ανά αρχική σύμβαση</h2>
      <p className="mt-1 text-xs text-muted-foreground">
        Εμφανίζονται μόνο συνδέσεις που καταγράφονται στο ΚΗΜΔΗΣ ή στον χειροκίνητο έλεγχο· δεν συνάγονται από τίτλους.
        Οι αξίες δεν αθροίζονται ως επιπλέον δαπάνη.
      </p>
      <ul className="mt-3 space-y-3 text-sm">
        {groups.map((g) => (
          <li key={g.parent} className="border-l-2 border-primary/40 pl-3">
            <div className="font-medium">
              Αρχική σύμβαση {g.parent}
              {g.parentContract ? ` · ${g.parentContract.title || ""}` : " · εκτός της επιλεγμένης περιόδου"}
            </div>
            <ul className="mt-1 space-y-1 text-xs">
              {g.acts.map((x) => (
                <li key={x.c.adam}>
                  <button className="link-btn" onClick={() => onDrill({ title: `Πράξη ${x.c.adam}`, rows: [x.c] })}>{x.c.adam}</button>{" "}
                  · {x.type} · {isoDate(x.c.displayDate)}
                  {x.basis && <span className="text-muted-foreground"> · {BASIS_LABEL[x.basis]}</span>}
                  {x.cautions.map((m) => <span key={m} className="block text-muted-foreground">{m}</span>)}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
      {unlinked.length > 0 && (
        <div className="mt-4">
          <h3 className="field-label">Χωρίς τεκμηριωμένη αρχική σύμβαση ({unlinked.length})</h3>
          <p className="text-xs text-muted-foreground">Η αρχική σύμβαση είναι άγνωστη· δεν αποδίδεται σε καμία σύμβαση.</p>
          <ul className="mt-1 space-y-1 text-xs">
            {unlinked.map((x) => (
              <li key={x.c.adam}>
                <button className="link-btn" onClick={() => onDrill({ title: `Πράξη ${x.c.adam}`, rows: [x.c] })}>{x.c.adam}</button> · {x.type} · {isoDate(x.c.displayDate)}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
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
