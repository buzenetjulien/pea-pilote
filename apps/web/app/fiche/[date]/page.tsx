import { notFound } from "next/navigation";
import { reconcile, suggestedOrders, type MonthlySheet } from "@pea/core";
import { db } from "@/lib/db";
import { fromIsoDate, toOrder } from "@/lib/convert";
import { requireUser } from "@/lib/supabase-server";
import { Tabs } from "../../nav";

export const dynamic = "force-dynamic";

export default async function SheetPage({ params }: { params: Promise<{ date: string }> }) {
  await requireUser();
  const { date } = await params;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) notFound();
  const row = await db.monthlySheet.findUnique({ where: { date: fromIsoDate(date) } });
  if (!row) notFound();
  const payload = row.payload as unknown as MonthlySheet;
  const sections = row.text.split("\n\n").slice(1);
  // Les fiches enregistrées avant le mode « cibles » n'ont pas de champ secondEtf.
  const suggested = suggestedOrders({ ...payload, secondEtf: payload.secondEtf ?? null });
  const monthStart = fromIsoDate(`${date.slice(0, 7)}-01`);
  const monthEnd = new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)), 1));
  const executed = (await db.order.findMany({ where: { date: { gte: monthStart, lt: monthEnd } } })).map(toOrder);
  const rec = reconcile(suggested, executed);
  return (
    <main>
      <h1>{row.subject}</h1>
      {sections.map((block, i) => {
        const [title, ...lines] = block.split("\n");
        return (
          <div className="card" key={i}>
            <strong>{title}</strong>
            <ul className="sheet">{lines.filter(Boolean).map((l, j) => <li key={j}>{l.replace(/^- /, "")}</li>)}</ul>
          </div>
        );
      })}
      <h2>Rapprochement avec les ordres réels</h2>
      <table>
        <thead><tr><th>Titre</th><th className="num">Suggéré</th><th className="num">Exécuté</th><th>État</th></tr></thead>
        <tbody>{rec.map((r) => <tr key={r.isin}><td>{r.name}</td><td className="num">{r.suggestedQty}</td><td className="num">{r.executedQty}</td><td>{r.note}</td></tr>)}</tbody>
      </table>
      <details><summary className="muted">Raisonnement du moteur</summary><ul>{payload.trace.map((t, i) => <li key={i}>{t}</li>)}</ul></details>
      <p className="muted">Envoyée par e-mail : {row.emailedAt ? row.emailedAt.toLocaleString("fr-FR", { timeZone: "Europe/Paris" }) : "non"} · push : {row.pushedAt ? "oui" : "non"}</p>
      <Tabs />
    </main>
  );
}
