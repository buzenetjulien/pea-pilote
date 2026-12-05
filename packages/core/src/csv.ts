/**
 * Import et export CSV des ordres (format de l'application : séparateur « ; », décimales à virgule).
 * L'import d'un relevé Invest Store sera ajouté avec un relevé réel comme modèle.
 */
import { formatEur, lineAmount, parseEurToCents, parsePriceE4, type Cents } from "./money";
import type { ExecutedOrder } from "./portfolio";
import type { SuggestedOrder } from "./engine";

export const ORDERS_CSV_HEADER = ["date", "isin", "sens", "quantite", "cours", "frais"] as const;

function priceToCsv(priceE4: number): string {
  const s = String(priceE4).padStart(5, "0");
  return `${s.slice(0, -4)},${s.slice(-4)}`;
}

function centsToCsv(c: Cents): string {
  const s = String(Math.abs(c)).padStart(3, "0");
  return `${c < 0 ? "-" : ""}${s.slice(0, -2)},${s.slice(-2)}`;
}

export function exportOrdersCsv(orders: ExecutedOrder[]): string {
  const rows = orders
    .slice()
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    .map((o) => [o.date, o.isin, o.side === "buy" ? "achat" : "vente", String(o.qty), priceToCsv(o.priceE4), centsToCsv(o.feeCents)].join(";"));
  return [ORDERS_CSV_HEADER.join(";"), ...rows].join("\n") + "\n";
}

export interface CsvParseResult {
  orders: Omit<ExecutedOrder, "id">[];
  errors: { line: number; message: string }[];
}

export function parseOrdersCsv(content: string): CsvParseResult {
  const lines = content.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim() !== "");
  const orders: Omit<ExecutedOrder, "id">[] = [];
  const errors: { line: number; message: string }[] = [];
  const header = lines[0]?.toLowerCase().split(";").map((h) => h.trim());
  if (!header || ORDERS_CSV_HEADER.some((h, i) => header[i] !== h)) {
    return { orders, errors: [{ line: 1, message: `en-tête attendu : ${ORDERS_CSV_HEADER.join(";")}` }] };
  }
  lines.slice(1).forEach((line, idx) => {
    const n = idx + 2;
    const cols = line.split(";").map((c) => c.trim());
    try {
      const [date, isin, sens, qty, price, fee] = cols as [string, string, string, string, string, string];
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`date invalide « ${date} »`);
      if (!/^[A-Z]{2}[A-Z0-9]{9}\d$/.test(isin)) throw new Error(`ISIN invalide « ${isin} »`);
      const side = sens === "achat" ? "buy" : sens === "vente" ? "sell" : null;
      if (!side) throw new Error(`sens invalide « ${sens} » (achat ou vente)`);
      if (!/^\d+$/.test(qty)) throw new Error(`quantité entière attendue, reçu « ${qty} »`);
      orders.push({ date, isin, side, qty: Number(qty), priceE4: parsePriceE4(price), feeCents: parseEurToCents(fee) });
    } catch (e) {
      errors.push({ line: n, message: (e as Error).message });
    }
  });
  return { orders, errors };
}

export interface ReconciliationLine {
  isin: string;
  name: string;
  suggestedQty: number;
  executedQty: number;
  suggestedTotalCents: Cents;
  executedTotalCents: Cents;
  differenceCents: Cents;
  note: string;
}

/** Rapproche les ordres suggérés d'une fiche des ordres réellement exécutés le même mois. */
export function reconcile(suggestedRaw: SuggestedOrder[], executed: ExecutedOrder[]): ReconciliationLine[] {
  // Deux ordres conseillés sur le même titre (ETF cœur + complément) se rapprochent ensemble.
  const merged = new Map<string, SuggestedOrder>();
  for (const s of suggestedRaw) {
    const prev = merged.get(s.isin);
    merged.set(s.isin, prev ? { ...prev, qty: prev.qty + s.qty, totalCents: prev.totalCents + s.totalCents } : s);
  }
  const suggested = [...merged.values()];
  return suggested.map((s) => {
    const ex = executed.filter((e) => e.isin === s.isin && e.side === "buy");
    const executedQty = ex.reduce((sum, e) => sum + e.qty, 0);
    const executedTotalCents = ex.reduce((sum, e) => sum + lineAmount(e.qty, e.priceE4) + e.feeCents, 0);
    const differenceCents = executedTotalCents - s.totalCents;
    const note =
      executedQty === 0
        ? "non exécuté"
        : executedQty !== s.qty
          ? `quantité différente (${executedQty} au lieu de ${s.qty})`
          : `exécuté, écart ${formatEur(differenceCents)} par rapport au pire cas`;
    return { isin: s.isin, name: s.name, suggestedQty: s.qty, executedQty, suggestedTotalCents: s.totalCents, executedTotalCents, differenceCents, note };
  });
}
