import { createFileRoute, redirect } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { IndicatorScoreCard } from "@/components/indicator-score-card";
import { hasSelectedIndicator } from "@/lib/indicator-score";
import {
  fetchMunicipalities,
  getClient,
  runAnalysis,
  type Analysis,
  type Contract,
  type Period,
} from "@/lib/procurement";

const TITLE = "Διαφάνεια Δημοσίων Συμβάσεων";
const DESC =
  "Διερεύνηση βιβλιογραφικά τεκμηριωμένων ενδείξεων σε ανοικτά δεδομένα δημοσίων συμβάσεων";

export const Route = createFileRoute("/")({
  // Test remix only: root goes to the v3.2 preview so the original page never queries production.
  beforeLoad: () => {
    throw redirect({ to: "/v32-preview" });
  },
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESC },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESC },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Index,
});

const DEFAULT_MUNI = "Δήμος Θεσσαλονίκης";
const PERIOD_LABEL: Record<Period, string> = {
  3: "01/01/2026 – 31/03/2026",
  6: "01/10/2025 – 31/03/2026",
  12: "01/04/2025 – 31/03/2026",
};
const pct = (n: number, d: number) =>
  d > 0 ? `${((n / d) * 100).toLocaleString("el-GR", { maximumFractionDigits: 1 })}%` : "—";
const eur = (v: number | null) =>
  v == null ? "—" : v.toLocaleString("el-GR", { style: "currency", currency: "EUR" });
const fmtDate = (d: string | null) => (d ? new Date(d).toLocaleDateString("el-GR") : "—");

function Index() {
  const [munis, setMunis] = useState<string[]>([]);
  const [muni, setMuni] = useState(DEFAULT_MUNI);
  const [period, setPeriod] = useState<Period>(12);
  const [ind, setInd] = useState({ single: true, noncomp: true, repeat: true });
  const [result, setResult] = useState<Analysis | null>(null);
  const [shown, setShown] = useState(ind);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [connected, setConnected] = useState<boolean | null>(null);
  const [drill, setDrill] = useState<{ title: string; rows: Contract[] } | null>(null);

  useEffect(() => {
    const ok = !!getClient();
    setConnected(ok);
    if (!ok) return;
    fetchMunicipalities()
      .then((m) => {
        setMunis(m);
        const first = m[0];
        if (!m.includes(DEFAULT_MUNI) && first) setMuni(first);
      })
      .catch((e) => setError(String(e.message ?? e)));
  }, []);

  const run = async () => {
    if (!hasSelectedIndicator(ind)) return;
    const selection = { ...ind };
    setLoading(true);
    setError(null);
    try {
      const r = await runAnalysis(muni, period, selection.repeat);
      setResult(r);
      setShown(selection);
    } catch (e: any) {
      setError(String(e.message ?? e));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border bg-card">
        <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
          <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">
            Ερευνητικό πρωτότυπο · Μεταπτυχιακή διπλωματική εργασία
          </p>
          <h1 className="mt-2 font-serif text-3xl text-foreground sm:text-4xl">{TITLE}</h1>
          <p className="mt-2 max-w-3xl text-muted-foreground">{DESC}</p>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
        {connected === false && (
          <div className="rounded-md border border-border bg-muted p-4 text-sm text-foreground">
            Δεν έχει ρυθμιστεί σύνδεση με τη βάση δεδομένων. Συνδέστε το υπάρχον έργο από τις
            Ρυθμίσεις έργου → Connectors → Supabase.
          </div>
        )}

        <section className="panel">
          <h2 className="section-title">Επιλογές ανάλυσης</h2>
          <div className="mt-4 grid gap-6 md:grid-cols-3">
            <label className="block">
              <span className="field-label">Αναθέτουσα αρχή / Δήμος</span>
              <select
                className="field mt-1"
                value={muni}
                onChange={(e) => setMuni(e.target.value)}
              >
                {(munis.length ? munis : [DEFAULT_MUNI]).map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </label>
            <div>
              <span className="field-label">Χρονικό διάστημα</span>
              <div className="mt-1 inline-flex overflow-hidden rounded-md border border-border">
                {([3, 6, 12] as Period[]).map((p) => (
                  <button
                    key={p}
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
                {(
                  [
                    ["single", "Μία μόνο προσφορά"],
                    ["noncomp", "Μη ανταγωνιστική διαδικασία"],
                    ["repeat", "Επαναλαμβανόμενες αναθέσεις"],
                  ] as const
                ).map(([k, l]) => (
                  <label key={k} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      className="accent-primary"
                      checked={ind[k]}
                      onChange={(e) => setInd({ ...ind, [k]: e.target.checked })}
                    />
                    {l}
                  </label>
                ))}
              </div>
            </fieldset>
          </div>
          <Button
            onClick={run}
            disabled={loading || !connected || !hasSelectedIndicator(ind)}
            className="mt-6 h-auto rounded-md bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground shadow-none hover:bg-primary hover:opacity-90 disabled:opacity-50"
          >
            {loading ? "Εκτέλεση…" : "Εκτέλεση ανάλυσης"}
          </Button>
          {!hasSelectedIndicator(ind) && <p className="mt-3 text-sm text-muted-foreground">Επιλέξτε τουλάχιστον μία ένδειξη για να εκτελέσετε την ανάλυση.</p>}
          {error && (
            <p className="mt-3 text-sm text-destructive">Σφάλμα ανάκτησης δεδομένων: {error}</p>
          )}
        </section>

        {result && <Results r={result} shown={shown} onDrill={setDrill} />}

        <section className="rounded-md border border-dashed border-border p-5 text-center text-sm text-muted-foreground">
          Επεξήγηση αποτελεσμάτων με ΤΝ — επόμενη έκδοση
        </section>

        <p className="border-t border-border pt-4 text-xs leading-relaxed text-muted-foreground">
          Οι παρουσιαζόμενες μετρήσεις αποτελούν ενδείξεις που μπορούν να υποστηρίξουν περαιτέρω
          διερεύνηση. Δεν αποτελούν απόδειξη διαφθοράς, παρατυπίας ή παράνομης συμπεριφοράς.
        </p>
      </main>

      {drill && <DrillModal {...drill} onClose={() => setDrill(null)} />}
    </div>
  );
}

function Results({
  r,
  shown,
  onDrill,
}: {
  r: Analysis;
  shown: { single: boolean; noncomp: boolean; repeat: boolean };
  onDrill: (d: { title: string; rows: Contract[] }) => void;
}) {
  const byAdam = useMemo(() => new Map(r.contracts.map((c) => [c.adam_contract, c])), [r]);
  return (
    <>
      <section className="panel">
        <h2 className="section-title">Κάλυψη ανάλυσης</h2>
        <dl className="mt-3 grid gap-4 sm:grid-cols-3">
          <Stat label="Αναθέτουσα αρχή" value={r.municipality} />
          <Stat label="Περίοδος" value={PERIOD_LABEL[r.period]} />
          <Stat label="Συμβάσεις που εξετάστηκαν" value={r.totalContracts.toLocaleString("el-GR")} />
        </dl>
        <p className="mt-4 text-xs text-muted-foreground">
          Πηγή: ΚΗΜΔΗΣ · Δήμοι Περιφέρειας Κεντρικής Μακεδονίας · Σταθερό σύνολο δεδομένων:
          01/04/2025 – 31/03/2026
        </p>
      </section>

      <IndicatorScoreCard analysis={r} selection={shown} />

      {(shown.single || shown.noncomp) && (
        <div className="grid gap-6 md:grid-cols-2">
          {shown.single && (
            <div className="panel">
              <h3 className="section-title">Μία μόνο προσφορά</h3>
              <p className="mt-3 font-serif text-4xl text-foreground">
                {r.singleBid.num}{" "}
                <span className="text-xl text-muted-foreground">
                  ({pct(r.singleBid.num, r.singleBid.den)})
                </span>
              </p>
              <p className="mt-1 text-sm text-foreground">
                {r.singleBid.num} από {r.singleBid.den} υπολογίσιμες συμβάσεις από ανταγωνιστικές
                διαδικασίες
              </p>
              <p className="mt-2 text-xs text-muted-foreground">
                Μη υπολογίσιμες: {r.singleBid.notComputable} · Εκτός πεδίου: {r.singleBid.outOfScope}
              </p>
              <button
                className="link-btn mt-4"
                onClick={() =>
                  onDrill({
                    title: "Συμβάσεις με μία μόνο προσφορά",
                    rows: r.contracts.filter((c) => c.single_bid_indicator === "Ναι"),
                  })
                }
              >
                Προβολή σχετικών συμβάσεων
              </button>
            </div>
          )}
          {shown.noncomp && (
            <div className="panel">
              <h3 className="section-title">Μη ανταγωνιστικές διαδικασίες</h3>
              <p className="mt-3 font-serif text-4xl text-foreground">
                {r.nonCompetitive.num}{" "}
                <span className="text-xl text-muted-foreground">
                  ({pct(r.nonCompetitive.num, r.nonCompetitive.den)})
                </span>
              </p>
              <p className="mt-1 text-sm text-foreground">
                {r.nonCompetitive.num} από {r.nonCompetitive.den} συμβάσεις με γνωστό είδος
                διαδικασίας
              </p>
              <p className="mt-2 text-xs text-muted-foreground">
                Άγνωστος τύπος διαδικασίας (εκτός παρονομαστή): {r.nonCompetitive.unknown}
              </p>
              <button
                className="link-btn mt-4"
                onClick={() =>
                  onDrill({
                    title: "Συμβάσεις μη ανταγωνιστικών διαδικασιών",
                    rows: r.contracts.filter(
                      (c) => c.procedure_competition_class === "Μη ανταγωνιστική",
                    ),
                  })
                }
              >
                Προβολή σχετικών συμβάσεων
              </button>
            </div>
          )}
        </div>
      )}

      {shown.repeat && (
        <section className="panel">
          <h2 className="section-title">Επαναλαμβανόμενες αναθέσεις</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Ομαδοποίηση ανά μοναδικό κλειδί αναδόχου. Η αξία αφορά μόνο την κατανεμητέα αξία χωρίς
            ΦΠΑ (σύνολο κατανεμητέας αξίας: {eur(r.totalAllocatable)}).
          </p>
          <ContractorTable r={r} byAdam={byAdam} onDrill={onDrill} />
        </section>
      )}
    </>
  );
}

function ContractorTable({
  r,
  byAdam,
  onDrill,
}: {
  r: Analysis;
  byAdam: Map<string, Contract>;
  onDrill: (d: { title: string; rows: Contract[] }) => void;
}) {
  const [page, setPage] = useState(0);
  const size = 15;
  const rows = r.contractors.slice(page * size, page * size + size);
  const pages = Math.max(1, Math.ceil(r.contractors.length / size));
  return (
    <>
      <div className="mt-4 overflow-x-auto">
        <table className="data-table">
          <thead>
            <tr>
              <th>Ανάδοχος</th>
              <th>ΑΦΜ</th>
              <th className="text-right">Πλήθος αναθέσεων</th>
              <th className="text-right">% επί συνόλου</th>
              <th className="text-right">Κατανεμητέα αξία</th>
              <th className="text-right">% αξίας</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.key}>
                <td>{s.name}</td>
                <td className="tabular-nums">{s.vat ?? "—"}</td>
                <td className="text-right tabular-nums">{s.count}</td>
                <td className="text-right tabular-nums">{pct(s.count, r.totalContracts)}</td>
                <td className="text-right tabular-nums">{eur(s.value)}</td>
                <td className="text-right tabular-nums">
                  {s.valueShare == null ? "—" : pct(s.valueShare, 1)}
                </td>
                <td className="text-right">
                  <button
                    className="link-btn"
                    onClick={() =>
                      onDrill({
                        title: `Συμβάσεις: ${s.name}`,
                        rows: s.contracts
                          .map((a) => byAdam.get(a))
                          .filter((c): c is Contract => !!c),
                      })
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
      <Pager page={page} pages={pages} setPage={setPage} total={r.contractors.length} />
    </>
  );
}

function Pager({
  page,
  pages,
  setPage,
  total,
}: {
  page: number;
  pages: number;
  setPage: (n: number) => void;
  total: number;
}) {
  return (
    <div className="mt-3 flex items-center justify-between text-sm text-muted-foreground">
      <span>Σύνολο: {total}</span>
      <div className="flex items-center gap-2">
        <button className="link-btn" disabled={page === 0} onClick={() => setPage(page - 1)}>
          ‹ Προηγούμενη
        </button>
        <span>
          {page + 1} / {pages}
        </span>
        <button
          className="link-btn"
          disabled={page >= pages - 1}
          onClick={() => setPage(page + 1)}
        >
          Επόμενη ›
        </button>
      </div>
    </div>
  );
}

function DrillModal({
  title,
  rows,
  onClose,
}: {
  title: string;
  rows: Contract[];
  onClose: () => void;
}) {
  const [page, setPage] = useState(0);
  const size = 20;
  const pages = Math.max(1, Math.ceil(rows.length / size));
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/40 p-4" onClick={onClose}>
      <div
        className="max-h-[90vh] w-full max-w-6xl overflow-auto rounded-lg bg-card p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <h3 className="font-serif text-xl text-foreground">{title}</h3>
          <button className="link-btn" onClick={onClose}>
            Κλείσιμο ✕
          </button>
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>ΑΔΑΜ</th>
                <th>Τίτλος</th>
                <th>Ημερομηνία</th>
                <th>Είδος διαδικασίας</th>
                <th className="text-right">Προσφορές</th>
                <th>CPV</th>
                <th className="text-right">Αξία χωρίς ΦΠΑ</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(page * size, page * size + size).map((c) => (
                <tr key={c.adam_contract}>
                  <td className="whitespace-nowrap tabular-nums">{c.adam_contract}</td>
                  <td className="min-w-64">{c.title ?? "—"}</td>
                  <td className="whitespace-nowrap">{fmtDate(c.analysis_date)}</td>
                  <td>{c.procedure_name ?? "—"}</td>
                  <td className="text-right">{c.bids_submitted ?? "—"}</td>
                  <td className="min-w-48 text-xs">
                    {c.cpv_codes ?? "—"}
                    {c.cpv_descriptions && (
                      <div className="text-muted-foreground">{c.cpv_descriptions}</div>
                    )}
                  </td>
                  <td className="whitespace-nowrap text-right tabular-nums">
                    {eur(c.analysis_value_without_vat)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pager page={page} pages={pages} setPage={setPage} total={rows.length} />
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="field-label">{label}</dt>
      <dd className="mt-1 text-lg text-foreground">{value}</dd>
    </div>
  );
}
