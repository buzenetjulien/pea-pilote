import { redirect } from "next/navigation";
import { sheetDateForMonth } from "@pea/core";
import { db } from "@/lib/db";
import { generateSheet } from "@/lib/jobs";
import { loadParams } from "@/lib/repo";
import { requireUser } from "@/lib/supabase-server";
import { toIsoDate } from "@/lib/convert";
import { Tabs } from "../nav";

export const dynamic = "force-dynamic";

async function generate(formData: FormData) {
  "use server";
  await requireUser();
  const date = String(formData.get("date"));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("date invalide");
  await generateSheet(date, { send: formData.get("send") === "on", force: true });
  redirect(`/fiche/${date}`);
}

export default async function SheetsPage() {
  await requireUser();
  const sheets = await db.monthlySheet.findMany({ orderBy: { date: "desc" }, take: 24 });
  const params = await loadParams();
  const today = toIsoDate(new Date());
  const plan = params.get("plan.settings", today);
  const hours = params.get("market.hours", today);
  const [y, m] = today.split("-").map(Number) as [number, number];
  const due = sheetDateForMonth(y, m, plan.investDayOfMonth, hours);
  return (
    <main>
      <h1>Fiches d'ordre</h1>
      <form action={generate} className="card grid">
        <label>Date de la fiche<input type="date" name="date" defaultValue={due} required /></label>
        <label>Envoyer (e-mail et push)<input type="checkbox" name="send" /></label>
        <button className="full" type="submit">Calculer la fiche</button>
        <p className="muted full">La fiche du mois est calculée et envoyée automatiquement le {due} au matin. Recalculer remplace la fiche de cette date.</p>
      </form>
      <h2>Journal</h2>
      <ul>
        {sheets.map((s) => (
          <li key={s.id}><a href={`/fiche/${s.date.toISOString().slice(0, 10)}`}>{s.subject}</a></li>
        ))}
        {sheets.length === 0 && <li className="muted">Aucune fiche pour l'instant.</li>}
      </ul>
      <Tabs />
    </main>
  );
}
