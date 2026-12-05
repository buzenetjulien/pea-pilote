import Link from "next/link";
import { formatBp, formatEur, formatPrice, frenchDate } from "@pea/core";
import { db } from "@/lib/db";
import { portfolioView } from "@/lib/portfolio-view";
import { requireUser } from "@/lib/supabase-server";
import { Tabs } from "./nav";
import { PushToggle } from "./push-toggle";

export const dynamic = "force-dynamic";

export default async function Home() {
  await requireUser();
  const v = await portfolioView();
  const [sheet, alerts] = await Promise.all([
    db.monthlySheet.findFirst({ orderBy: { date: "desc" } }),
    db.alert.findMany({ orderBy: { createdAt: "desc" }, take: 5 }),
  ]);
  const s = v.snapshot;
  const gain = s.lines.reduce((sum, l) => sum + l.unrealizedGainCents, 0);
  const w = v.withdrawal;
  return (
    <main>
      <h1>Mon PEA</h1>
      <div className="card">
        <div className="muted">Valeur estimée</div>
        <div className="big">{formatEur(s.totalValueCents)}</div>
        <div className="muted">
          Versé {formatEur(v.contributed)} · plus-value latente {formatEur(gain)} · espèces (cagnotte) {formatEur(s.cashCents)}
        </div>
        {v.missing.length > 0 && <p className="warn">Sans cours récent, valorisé au prix de revient : {v.missing.join(", ")}.</p>}
      </div>

      <div className="card">
        <div className="muted">Fiche du mois</div>
        {sheet ? (
          <p>
            <Link href={`/fiche/${sheet.date.toISOString().slice(0, 10)}`}>{sheet.subject}</Link>
          </p>
        ) : (
          <p>Pas encore de fiche. <Link href="/fiche">Générer la fiche</Link></p>
        )}
      </div>

      <h2>Lignes</h2>
      <table>
        <thead><tr><th>Titre</th><th className="num">Qté</th><th className="num">Cours</th><th className="num">Valeur</th><th className="num">Poids</th></tr></thead>
        <tbody>
          {s.lines.map((l) => (
            <tr key={l.isin}>
              <td>{v.byIsin.get(l.isin)?.name}</td>
              <td className="num">{l.qty}</td>
              <td className="num">{formatPrice(l.priceE4)}</td>
              <td className="num">{formatEur(l.valueCents)}</td>
              <td className="num">{formatBp(l.weightBp)}</td>
            </tr>
          ))}
          {s.lines.length === 0 && <tr><td colSpan={5} className="muted">Aucune ligne. Saisis tes ordres dans l'onglet Ordres.</td></tr>}
        </tbody>
      </table>
      <p className="muted">ETF {formatBp(s.etfWeightBp)} · actions {formatBp(s.stocksWeightBp)} · espèces {formatBp(s.cashWeightBp)}</p>

      <h2>Fiscalité</h2>
      <div className="card">
        <div>5 ans du PEA : {frenchDate(w.lockDate)} {w.afterLock ? "(atteint)" : `(dans ${w.daysToLock} jours)`}</div>
        <div>Marge sous le plafond de versements : {formatEur(v.remaining)}</div>
        <div>
          Retrait total aujourd'hui : {formatEur(w.netCents)} nets
          {w.gainCents > 0 && ` (impôt ${formatEur(w.incomeTaxCents)}, prélèvements sociaux ${formatEur(w.socialLevyCents)})`}
          {w.closesPlan && ", et clôture du plan"}
        </div>
      </div>

      <h2>Dernières alertes</h2>
      {alerts.length === 0 ? <p className="muted">Aucune alerte.</p> : (
        <ul>{alerts.map((a) => <li key={a.id} className={a.level === "warning" ? "warn" : ""}>{a.message}</li>)}</ul>
      )}
      <PushToggle />
      <Tabs />
    </main>
  );
}
