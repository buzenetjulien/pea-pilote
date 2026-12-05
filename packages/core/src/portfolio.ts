/**
 * Portefeuille : instruments, ordres réels, grand livre d'espèces, positions et poids.
 *
 * La cagnotte n'est jamais un solde saisi : c'est la somme des mouvements d'espèces.
 */
import { assertInt, divRoundHalfUp, lineAmount, shareBp, type Bp, type Cents, type PriceE4 } from "./money";
import type { IsoDate } from "./params";

export type InstrumentKind = "etf" | "stock";

export interface PeaEligibility {
  eligible: boolean;
  /** Document ou raisonnement : DIC de l'ETF, pays du siège, confirmation utilisateur… */
  source: string;
  checkedAt: IsoDate;
}

export interface Instrument {
  isin: string;
  ticker: string;
  name: string;
  kind: InstrumentKind;
  /** Code MIC de la place de cotation, ex. XPAR. */
  mic: string;
  currency: string;
  /** Secteur (actions uniquement). */
  sector?: string;
  /** Pays du siège (code ISO). */
  country?: string;
  /** Pas de cotation en dix-millièmes d'euro. */
  tickE4: PriceE4;
  pea: PeaEligibility;
}

export type OrderSide = "buy" | "sell";

export interface ExecutedOrder {
  id: string;
  date: IsoDate;
  isin: string;
  side: OrderSide;
  qty: number;
  priceE4: PriceE4;
  feeCents: Cents;
  /** Ordre payé avec une prime : hors du compte des ordres mensuels. */
  bonusId?: string;
}

export type CashKind =
  | "contribution"
  | "bonus"
  | "buy"
  | "sell"
  | "dividend"
  | "subscription"
  | "custody"
  | "adjustment";

export interface CashMovement {
  date: IsoDate;
  kind: CashKind;
  /** Signé : positif = entrée d'espèces dans le PEA. */
  amountCents: Cents;
  orderId?: string;
  label?: string;
}

export class PortfolioError extends Error {}

/** Vérifie qu'un ordre peut être enregistré : quantité entière, titre éligible, quantité détenue suffisante. */
export function validateOrder(order: ExecutedOrder, instrument: Instrument | undefined, heldQty: number): void {
  assertInt(order.qty, "quantité");
  assertInt(order.priceE4, "cours");
  assertInt(order.feeCents, "frais");
  if (!instrument) throw new PortfolioError(`titre inconnu : ${order.isin}`);
  if (order.qty <= 0) throw new PortfolioError("la quantité doit être un entier positif (pas de fraction dans un PEA)");
  if (order.priceE4 <= 0) throw new PortfolioError("le cours doit être positif");
  if (order.feeCents < 0) throw new PortfolioError("les frais ne peuvent pas être négatifs");
  if (order.side === "buy" && !instrument.pea.eligible) {
    throw new PortfolioError(
      `${instrument.name} (${instrument.isin}) n'est pas éligible au PEA (vérifié le ${instrument.pea.checkedAt}, source : ${instrument.pea.source})`,
    );
  }
  if (order.side === "sell" && order.qty > heldQty) {
    throw new PortfolioError(`vente de ${order.qty} titres alors que ${heldQty} sont détenus`);
  }
}

/** Mouvement d'espèces induit par un ordre exécuté. */
export function cashMovementForOrder(order: ExecutedOrder): CashMovement {
  const gross = lineAmount(order.qty, order.priceE4);
  const amountCents = order.side === "buy" ? -(gross + order.feeCents) : gross - order.feeCents;
  return { date: order.date, kind: order.side, amountCents, orderId: order.id };
}

/** Solde d'espèces à une date (incluse). */
export function cashBalance(movements: CashMovement[], asOf?: IsoDate): Cents {
  return movements.filter((m) => asOf === undefined || m.date <= asOf).reduce((s, m) => s + m.amountCents, 0);
}

export interface Position {
  isin: string;
  qty: number;
  /** Coût total d'acquisition restant, frais d'achat compris. */
  costBasisCents: Cents;
  /** Prix de revient unitaire, frais compris, en dix-millièmes d'euro. */
  unitCostE4: PriceE4;
  realizedGainCents: Cents;
}

/** Positions calculées à partir des ordres, triés par date (prix de revient moyen pondéré, frais inclus). */
export function computePositions(orders: ExecutedOrder[], asOf?: IsoDate): Map<string, Position> {
  const sorted = orders
    .filter((o) => asOf === undefined || o.date <= asOf)
    .slice()
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const positions = new Map<string, Position>();
  for (const o of sorted) {
    const p = positions.get(o.isin) ?? { isin: o.isin, qty: 0, costBasisCents: 0, unitCostE4: 0, realizedGainCents: 0 };
    const gross = lineAmount(o.qty, o.priceE4);
    if (o.side === "buy") {
      p.qty += o.qty;
      p.costBasisCents += gross + o.feeCents;
    } else {
      if (o.qty > p.qty) throw new PortfolioError(`vente de ${o.qty} ${o.isin} le ${o.date} pour ${p.qty} détenus`);
      const costRemoved = divRoundHalfUp(p.costBasisCents * o.qty, p.qty);
      p.realizedGainCents += gross - o.feeCents - costRemoved;
      p.qty -= o.qty;
      p.costBasisCents -= costRemoved;
    }
    p.unitCostE4 = p.qty > 0 ? divRoundHalfUp(p.costBasisCents * 100, p.qty) : 0;
    positions.set(o.isin, p);
  }
  return positions;
}

export interface ValuedLine {
  isin: string;
  kind: InstrumentKind;
  sector?: string;
  qty: number;
  priceE4: PriceE4;
  valueCents: Cents;
  costBasisCents: Cents;
  unrealizedGainCents: Cents;
  weightBp: Bp;
}

export interface PortfolioSnapshot {
  lines: ValuedLine[];
  cashCents: Cents;
  investedValueCents: Cents;
  totalValueCents: Cents;
  etfValueCents: Cents;
  stocksValueCents: Cents;
  etfWeightBp: Bp;
  stocksWeightBp: Bp;
  cashWeightBp: Bp;
}

/** Valorisation du portefeuille au cours fourni pour chaque titre détenu. */
export function valuePortfolio(
  positions: Map<string, Position>,
  instruments: Map<string, Instrument>,
  prices: Map<string, PriceE4>,
  cashCents: Cents,
): PortfolioSnapshot {
  const raw: Omit<ValuedLine, "weightBp">[] = [];
  for (const p of positions.values()) {
    if (p.qty === 0) continue;
    const inst = instruments.get(p.isin);
    if (!inst) throw new PortfolioError(`titre inconnu : ${p.isin}`);
    const price = prices.get(p.isin);
    if (price === undefined) throw new PortfolioError(`pas de cours pour ${inst.name} (${p.isin})`);
    const valueCents = lineAmount(p.qty, price);
    raw.push({
      isin: p.isin,
      kind: inst.kind,
      sector: inst.sector,
      qty: p.qty,
      priceE4: price,
      valueCents,
      costBasisCents: p.costBasisCents,
      unrealizedGainCents: valueCents - p.costBasisCents,
    });
  }
  const investedValueCents = raw.reduce((s, l) => s + l.valueCents, 0);
  const totalValueCents = investedValueCents + cashCents;
  const lines = raw.map((l) => ({ ...l, weightBp: shareBp(l.valueCents, totalValueCents) }));
  const etfValueCents = raw.filter((l) => l.kind === "etf").reduce((s, l) => s + l.valueCents, 0);
  const stocksValueCents = investedValueCents - etfValueCents;
  return {
    lines,
    cashCents,
    investedValueCents,
    totalValueCents,
    etfValueCents,
    stocksValueCents,
    etfWeightBp: shareBp(etfValueCents, totalValueCents),
    stocksWeightBp: shareBp(stocksValueCents, totalValueCents),
    cashWeightBp: shareBp(cashCents, totalValueCents),
  };
}

/** Total des versements à une date (incluse). */
export function totalContributions(movements: CashMovement[], asOf?: IsoDate): Cents {
  return movements
    .filter((m) => (m.kind === "contribution" || m.kind === "bonus") && (asOf === undefined || m.date <= asOf))
    .reduce((s, m) => s + m.amountCents, 0);
}
