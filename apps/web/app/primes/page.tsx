import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  bonusDossier,
  bonusEnvelope,
  checkBonusPlan,
  formatBp,
  formatEur,
  formatPrice,
  parseBonusAnswer,
  parseEurToCents,
  reconcile,
  type BonusPlanCheck,
} from "@pea/core";
import { InputError, deleteBonus, latestQuotes, loadBonuses, loadCash, loadInstruments, loadOrders, loadParams, recordBonus, saveBonusAnswer, saveBonusDossier } from "@/lib/repo";
import { requireUser } from "@/lib/supabase-server";
import { toIsoDate } from "@/lib/convert";
import { db } from "@/lib/db";
import { Tabs } from "../nav";
import { CopyButton } from "./copy-button";

export const dynamic = "force-dynamic";

function back(id?: string, error?: string): never {
  const q = new URLSearchParams();
  if (id) q.set("id", id);
  if (error) q.set("e", error);
  redirect(`/primes${q.size ? `?${q}` : ""}`);
}

/** Enveloppe d'une prime au jour J, avec les derniers cours connus. */
async function envelopeFor(id: string) {
  const bonus = await db.bonus.findUniqueOrThrow({ where: { id } });
  const today = toIsoDate(new Date());
  const date = toIsoDate(bonus.date) > today ? toIsoDate(bonus.date) : today;
  const [params, instruments, orders, cash, quotes] = await Promise.all([loadParams(), loadInstruments(), loadOrders(), loadCash(), latestQuotes()]);
  const env = bonusEnvelope({ date, bonusId: id, params, instruments, orders, cash, quotes });
  return { bonus, env, params, instruments, orders };
}

async function addBonus(fd: FormData) {
  "use server";
  await requireUser();
  let id: string;
  try {
    id = await recordBonus(String(fd.get("date")), parseEurToCents(String(fd.get("amount"))), String(fd.get("label") || "") || undefined);
  } catch (e) {
    back(undefined, (e as Error).message);
  }
  revalidatePath("/");
  back(id);
}

async function removeBonus(fd: FormData) {
  "use server";
  await requireUser();
  try {
    await deleteBonus(String(fd.get("id")));
  } catch (e) {
    back(String(fd.get("id")), (e as Error).message);
  }
  back();
}

async function freezeDossier(fd: FormData) {
  "use server";
  await requireUser();
  const id = String(fd.get("id"));
  const { env, instruments } = await envelopeFor(id);
  await saveBonusDossier(id, bonusDossier(env, instruments));
  back(id);
}

async function submitAnswer(fd: FormData) {
  "use server";
  await requireUser();
  const id = String(fd.get("id"));
  const answer = String(fd.get("answer") ?? "");
  try {
    const parsed = parseBonusAnswer(answer);
    if (parsed.bonusId && parsed.bonusId !== id) throw new InputError("la réponse concerne une autre prime");
    const { env, params, instruments } = await envelopeFor(id);
    const check = checkBonusPlan(env, parsed.picks, params, instruments);
    await saveBonusAnswer(id, answer, { ...check, summary: parsed.summary, checkedAt: new Date().toISOString() } as unknown as object);
  } catch (e) {
    back(id, (e as Error).message);
  }
  back(id);
}

export default async function BonusPage({ searchParams }: { searchParams: Promise<{ id?: string; e?: string }> }) {
  await requireUser();
  const sp = await searchParams;
  const bonuses = await loadBonuses();
  const today = toIsoDate(new Date());
  const selected = sp.id ? bonuses.find((b) => b.id === sp.id) : bonuses[0];
  const detail = selected ? await envelopeFor(selected.id) : null;
  const plan = (selected?.plan ?? null) as (BonusPlanCheck & { summary: string | null; checkedAt: string }) | null;
  const executed = detail ? detail.orders.filter((o) => o.bonusId === selected!.id) : [];

  return (
    <main>
      <h1>Primes</h1>
      <p className="muted">
        Les primes forment une poche à part : la stratégie mensuelle ne les voit pas. Elles vont entièrement en actions ; tes règles habituelles
        sont levées pour ces achats et seulement signalées. Restent contrôlés : éligibilité PEA, actions entières, montant disponible, nombre d'ordres.
      </p>
      {sp.e && <p className="error">{sp.e}</p>}

      <h2>Saisir une prime</h2>
      <form action={addBonus} className="card grid">
        <label>Date du versement sur le PEA<input type="date" name="date" defaultValue={today} required /></label>
        <label>Montant (€)<input name="amount" inputMode="decimal" placeholder="2 500,00" required /></label>
        <label className="full">Libellé<input name="label" placeholder="Prime d'avril" /></label>
        <button className="full" type="submit">Enregistrer la prime</button>
      </form>

      {bonuses.length > 0 && (
        <>
          <h2>Primes enregistrées</h2>
          <table>
            <tbody>
              {bonuses.map((b) => (
                <tr key={b.id}>
                  <td><a href={`/primes?id=${b.id}`}>{toIsoDate(b.date)}</a></td>
                  <td>{b.label ?? "Prime"}</td>
                  <td className="num">{formatEur(Number(b.amountCents))}</td>
                  <td>{b.plan ? "plan vérifié" : b.dossier ? "dossier prêt" : "à préparer"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      {selected && detail && (
        <>
          <h2>Prime du {toIsoDate(selected.date)} : {formatEur(Number(selected.amountCents))}</h2>
          <p>
            Disponible pour les primes : <strong>{formatEur(detail.env.availableCents)}</strong> · poche des primes :{" "}
            {formatEur(detail.env.bonusPocket.totalValueCents)}
          </p>

          <h3>1. Titres possibles</h3>
          <table>
            <thead><tr><th>Titre</th><th className="num">Cours</th><th className="num">Prix limite</th><th className="num">1 action, frais compris</th><th className="num">Max</th><th className="num">Poids PEA</th></tr></thead>
            <tbody>
              {detail.env.candidates.map((c) => (
                <tr key={c.isin}>
                  <td>{c.name}</td>
                  <td className="num">{formatPrice(c.quote.priceE4)}<br /><span className="muted">{c.quote.asOf.slice(0, 10)}</span></td>
                  <td className="num">{formatPrice(c.limitPriceE4)}</td>
                  <td className="num">{formatEur(c.oneShareCostCents)}</td>
                  <td className="num">{c.maxQty}</td>
                  <td className="num">{formatBp(c.weightBp)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {detail.env.excluded.length > 0 && (
            <ul className="muted">{detail.env.excluded.map((x) => <li key={x.isin}>{x.name} : {x.reason}</li>)}</ul>
          )}

          <h3>2. Dossier à coller dans Claude</h3>
          <p className="muted">Colle ce dossier dans Claude (ou dans le projet), qui choisit selon l'actualité du moment et répond avec un bloc JSON.</p>
          {(() => {
            const dossier = selected.dossier ?? bonusDossier(detail.env, detail.instruments);
            return (
              <div className="card">
                <textarea readOnly rows={12} value={dossier} />
                <CopyButton text={dossier} />
                <form action={freezeDossier}><input type="hidden" name="id" value={selected.id} /><button className="secondary" type="submit">{selected.dossier ? "Régénérer avec les derniers cours" : "Figer ce dossier"}</button></form>
              </div>
            );
          })()}

          <h3>3. Réponse de Claude</h3>
          <form action={submitAnswer} className="card">
            <input type="hidden" name="id" value={selected.id} />
            <textarea name="answer" rows={8} defaultValue={selected.answer ?? ""} placeholder="Colle ici la réponse complète, avec son bloc JSON" required />
            <button type="submit">Vérifier la réponse</button>
          </form>

          {plan && (
            <div className="card">
              <strong>{plan.ok ? "Plan conforme" : "Plan refusé"}</strong> <span className="muted">(vérifié le {plan.checkedAt.slice(0, 10)})</span>
              {plan.summary && <p>{plan.summary}</p>}
              {plan.errors.length > 0 && <ul className="error">{plan.errors.map((e, i) => <li key={i}>{e}</li>)}</ul>}
              {plan.warnings.length > 0 && <ul>{plan.warnings.map((w, i) => <li key={i}>Info : {w}</li>)}</ul>}
              <table>
                <thead><tr><th>Ordre conseillé</th><th className="num">Qté</th><th className="num">Prix limite</th><th className="num">Frais</th><th className="num">Total maximum</th></tr></thead>
                <tbody>
                  {plan.orders.map((o) => (
                    <tr key={o.isin}><td>{o.name}{o.why ? <><br /><span className="muted">{o.why}</span></> : null}</td><td className="num">{o.qty}</td><td className="num">{formatPrice(o.limitPriceE4)}</td><td className="num">{formatEur(o.feeCents)}</td><td className="num">{formatEur(o.totalCents)}</td></tr>
                  ))}
                </tbody>
              </table>
              <p>Total : {formatEur(plan.totalCents)} · reste : {formatEur(plan.leftoverCents)}</p>
              <p className="muted">Ordres à cours limité, à passer toi-même dans Invest Store. Ensuite, saisis-les dans <a href={`/ordres?prime=${selected.id}`}>Ordres</a>, poche « Prime du {toIsoDate(selected.date)} ».</p>
              {plan.ok && executed.length > 0 && (
                <table>
                  <thead><tr><th>Rapprochement</th><th className="num">Conseillé</th><th className="num">Exécuté</th><th>État</th></tr></thead>
                  <tbody>{reconcile(plan.orders, executed).map((r) => <tr key={r.isin}><td>{r.name}</td><td className="num">{r.suggestedQty}</td><td className="num">{r.executedQty}</td><td>{r.note}</td></tr>)}</tbody>
                </table>
              )}
            </div>
          )}

          <form action={removeBonus}><input type="hidden" name="id" value={selected.id} /><button className="secondary" type="submit">Supprimer cette prime</button></form>
          <p className="muted">Aide à la décision, pas un conseil en investissement personnalisé.</p>
        </>
      )}
      <Tabs />
    </main>
  );
}
