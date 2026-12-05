import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { formatEur, formatPrice, parseEurToCents, parseOrdersCsv, parsePriceE4, computePositions } from "@pea/core";
import { InputError, deleteOrder, loadBonuses, loadCash, loadInstruments, loadOrders, recordCash, recordOrder } from "@/lib/repo";
import { requireUser } from "@/lib/supabase-server";
import { toIsoDate } from "@/lib/convert";
import { Tabs } from "../nav";

export const dynamic = "force-dynamic";

function back(error?: string): never {
  redirect(error ? `/ordres?e=${encodeURIComponent(error)}` : "/ordres?ok=1");
}

async function addOrder(fd: FormData) {
  "use server";
  await requireUser();
  try {
    const qtyRaw = String(fd.get("qty"));
    if (!/^\d+$/.test(qtyRaw)) throw new InputError("quantité entière attendue (pas de fraction dans un PEA)");
    await recordOrder({
      date: String(fd.get("date")),
      isin: String(fd.get("isin")),
      side: fd.get("side") === "sell" ? "sell" : "buy",
      qty: Number(qtyRaw),
      priceE4: parsePriceE4(String(fd.get("price"))),
      feeCents: parseEurToCents(String(fd.get("fee"))),
      bonusId: String(fd.get("pocket") || "") || undefined,
    }, "manual", String(fd.get("note") || "") || undefined);
  } catch (e) {
    back((e as Error).message);
  }
  revalidatePath("/");
  back();
}

async function addCash(fd: FormData) {
  "use server";
  await requireUser();
  try {
    const kind = String(fd.get("kind")) as "contribution" | "dividend" | "subscription" | "custody" | "adjustment";
    let amount = parseEurToCents(String(fd.get("amount")));
    if (kind === "subscription" || kind === "custody") amount = -Math.abs(amount);
    await recordCash(String(fd.get("date")), kind, amount, String(fd.get("label") || "") || undefined);
  } catch (e) {
    back((e as Error).message);
  }
  back();
}

async function importCsv(fd: FormData) {
  "use server";
  await requireUser();
  const { orders, errors } = parseOrdersCsv(String(fd.get("csv") ?? ""));
  if (errors.length > 0) back(errors.map((e) => `ligne ${e.line} : ${e.message}`).join(" ; "));
  const done: string[] = [];
  for (const o of orders) {
    try {
      await recordOrder(o, "csv");
      done.push(o.isin);
    } catch (e) {
      back(`${done.length} ordre(s) importé(s), puis erreur sur ${o.date} ${o.isin} : ${(e as Error).message}`);
    }
  }
  back();
}

async function removeOrder(fd: FormData) {
  "use server";
  await requireUser();
  await deleteOrder(String(fd.get("id")));
  back();
}

export default async function OrdersPage({ searchParams }: { searchParams: Promise<{ e?: string; ok?: string; prime?: string }> }) {
  await requireUser();
  const sp = await searchParams;
  const [instruments, orders, cash, bonuses] = await Promise.all([loadInstruments(), loadOrders(), loadCash(), loadBonuses()]);
  const byIsin = new Map(instruments.map((i) => [i.isin, i]));
  const positions = computePositions(orders);
  const today = toIsoDate(new Date());
  return (
    <main>
      <h1>Ordres et versements</h1>
      {sp.e && <p className="error">{sp.e}</p>}
      {sp.ok && <p className="ok">Enregistré.</p>}

      <h2>Saisir un ordre exécuté</h2>
      <form action={addOrder} className="card grid">
        <label>Date<input type="date" name="date" defaultValue={today} required /></label>
        <label>Sens<select name="side"><option value="buy">Achat</option><option value="sell">Vente</option></select></label>
        <label className="full">Titre
          <select name="isin" required>
            {instruments.map((i) => (
              <option key={i.isin} value={i.isin} disabled={!i.pea.eligible}>
                {i.name} ({i.ticker}){i.pea.eligible ? "" : " — non éligible PEA"}
              </option>
            ))}
          </select>
        </label>
        <label>Quantité (entière)<input name="qty" inputMode="numeric" pattern="\d+" required /></label>
        <label>Cours d'exécution (€)<input name="price" inputMode="decimal" placeholder="5,0125" required /></label>
        <label>Frais (€)<input name="fee" inputMode="decimal" placeholder="0,99" required /></label>
        <label>Note<input name="note" /></label>
        <label className="full">Poche
          <select name="pocket" defaultValue={sp.prime ?? ""}>
            <option value="">Stratégie mensuelle</option>
            {bonuses.map((b) => (
              <option key={b.id} value={b.id}>Prime du {toIsoDate(b.date)} ({formatEur(Number(b.amountCents))})</option>
            ))}
          </select>
        </label>
        <button className="full" type="submit">Enregistrer l'ordre</button>
      </form>

      <h2>Versement, dividende ou frais</h2>
      <form action={addCash} className="card grid">
        <label>Date<input type="date" name="date" defaultValue={today} required /></label>
        <label>Type
          <select name="kind">
            <option value="contribution">Versement</option>
            <option value="dividend">Dividende</option>
            <option value="subscription">Abonnement Invest Store</option>
            <option value="custody">Droits de garde</option>
            <option value="adjustment">Ajustement</option>
          </select>
        </label>
        <label>Montant (€)<input name="amount" inputMode="decimal" placeholder="200,00" required /></label>
        <label>Libellé<input name="label" /></label>
        <button className="full" type="submit">Enregistrer</button>
      </form>

      <h2>Historique</h2>
      <p><a href="/api/export">Exporter les ordres en CSV</a></p>
      <table>
        <thead><tr><th>Date</th><th>Titre</th><th className="num">Qté</th><th className="num">Cours</th><th className="num">Frais</th><th /></tr></thead>
        <tbody>
          {orders.slice().reverse().map((o) => (
            <tr key={o.id}>
              <td>{o.date}</td>
              <td>{o.side === "sell" ? "Vente " : ""}{byIsin.get(o.isin)?.name}{o.bonusId ? " (prime)" : ""}</td>
              <td className="num">{o.qty}</td>
              <td className="num">{formatPrice(o.priceE4)}</td>
              <td className="num">{formatEur(o.feeCents)}</td>
              <td><form action={removeOrder}><input type="hidden" name="id" value={o.id} /><button className="secondary" type="submit">Suppr.</button></form></td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>Prix de revient</h2>
      <table>
        <thead><tr><th>Titre</th><th className="num">Qté</th><th className="num">PRU (frais compris)</th></tr></thead>
        <tbody>{[...positions.values()].filter((p) => p.qty > 0).map((p) => (
          <tr key={p.isin}><td>{byIsin.get(p.isin)?.name}</td><td className="num">{p.qty}</td><td className="num">{formatPrice(p.unitCostE4)}</td></tr>
        ))}</tbody>
      </table>

      <h2>Mouvements d'espèces</h2>
      <table>
        <tbody>{cash.slice(-15).reverse().map((c, i) => (
          <tr key={i}><td>{c.date}</td><td>{c.label ?? c.kind}</td><td className="num">{formatEur(c.amountCents)}</td></tr>
        ))}</tbody>
      </table>

      <h2>Importer un CSV</h2>
      <form action={importCsv} className="card">
        <p className="muted">Format : <code>date;isin;sens;quantite;cours;frais</code>, une ligne par ordre (ex. <code>2026-12-21;FR001400U5Q4;achat;25;5,0125;0,99</code>). L'import d'un relevé Invest Store viendra avec un relevé réel comme modèle.</p>
        <textarea name="csv" required defaultValue={"date;isin;sens;quantite;cours;frais\n"} />
        <button type="submit">Importer</button>
      </form>
      <Tabs />
    </main>
  );
}
