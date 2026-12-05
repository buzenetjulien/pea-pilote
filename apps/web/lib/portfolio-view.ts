import { cashBalance, computePositions, estimateWithdrawal, remainingCap, totalContributions, valuePortfolio, type Quote } from "@pea/core";
import { latestQuotes, loadCash, loadInstruments, loadOrders, loadParams } from "./repo";
import { toIsoDate } from "./convert";

/** Vue d'ensemble du portefeuille à aujourd'hui, avec les titres sans cours signalés. */
export async function portfolioView() {
  const today = toIsoDate(new Date());
  const [params, instruments, orders, cash, quotes] = await Promise.all([loadParams(), loadInstruments(), loadOrders(), loadCash(), latestQuotes()]);
  const byIsin = new Map(instruments.map((i) => [i.isin, i]));
  const positions = computePositions(orders);
  const missing = [...positions.values()].filter((p) => p.qty > 0 && !quotes[p.isin]).map((p) => byIsin.get(p.isin)?.name ?? p.isin);
  const prices = new Map(Object.entries(quotes).map(([k, q]) => [k, q.priceE4]));
  // À défaut de cours, on valorise au prix de revient pour ne pas bloquer l'affichage (signalé à l'écran).
  for (const p of positions.values()) if (p.qty > 0 && !prices.has(p.isin)) prices.set(p.isin, p.unitCostE4);
  const cashCents = cashBalance(cash);
  const snapshot = valuePortfolio(positions, byIsin, prices, cashCents);
  const plan = params.get("plan.settings", today);
  const tax = params.get("tax.pea", today);
  const contributed = totalContributions(cash);
  const withdrawal = estimateWithdrawal(today, plan.openingDate, snapshot.totalValueCents, contributed, tax);
  return {
    today, params, instruments, byIsin, positions, snapshot, quotes: quotes as Record<string, Quote>, missing,
    contributed, remaining: remainingCap(contributed, tax), withdrawal, plan,
  };
}
