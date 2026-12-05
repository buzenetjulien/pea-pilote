/**
 * Moteur de la fiche d'ordre mensuelle.
 *
 * Fonction pure : on lui passe des données datées, elle renvoie la fiche et la trace de son raisonnement.
 */
import { costOf, limitPrice, maxAffordable, sizeCoreOrder, type SizedOrder } from "./allocation";
import { skippingOrderLosesWaiver, subscriptionStatus, type SubscriptionStatus } from "./fees";
import { formatBp, formatEur, formatPrice, lineAmount, shareBp, type Bp, type Cents, type PriceE4 } from "./money";
import type { DatedParam, FeeSchedule, IsoDate, ParamStore, PlanSettings, PortfolioRules } from "./params";
import {
  cashBalance,
  computePositions,
  totalContributions,
  valuePortfolio,
  type CashMovement,
  type ExecutedOrder,
  type Instrument,
  type PortfolioSnapshot,
} from "./portfolio";
import { checkStockPurchase, failedChecks, type RuleCheck } from "./rules";

export interface Quote {
  priceE4: PriceE4;
  /** Horodatage ISO du cours. */
  asOf: string;
  source: string;
  /** « temps réel », « différé 15 min », « clôture »… */
  delay: string;
}

export interface MonthlyInput {
  date: IsoDate;
  params: ParamStore;
  instruments: Instrument[];
  orders: ExecutedOrder[];
  cash: CashMovement[];
  quotes: Record<string, Quote>;
}

export interface SuggestedOrder {
  isin: string;
  ticker: string;
  name: string;
  qty: number;
  limitPriceE4: PriceE4;
  amountCents: Cents;
  feeCents: Cents;
  feeBp: Bp;
  feeCappedByLaw: boolean;
  totalCents: Cents;
  quote: Quote;
}

export type StockDecision =
  | { kind: "buy"; order: SuggestedOrder; checks: RuleCheck[]; reason: string }
  | {
      kind: "wait";
      candidateIsin: string | null;
      candidateName: string | null;
      reason: string;
      checks: RuleCheck[];
      /** Nombre de mois avant que l'achat devienne possible, prix constants. `null` si pas dans l'horizon. */
      monthsUntilPossible: number | null;
    };

export interface ConcentrationAlert {
  level: "info" | "warning";
  message: string;
}

export interface OutOfReach {
  isin: string;
  name: string;
  oneShareCostCents: Cents;
  reachableCents: Cents;
}

export interface MonthlySheet {
  date: IsoDate;
  paramsUsed: Pick<DatedParam, "key" | "validFrom" | "source" | "confirmed">[];
  unconfirmedParams: string[];
  cashBeforeCents: Cents;
  plannedContributionAddedCents: Cents;
  etf: { order: SuggestedOrder | null; reason: string };
  stock: StockDecision;
  kittyAfterCents: Cents;
  monthlySatelliteEstimateCents: Cents;
  nextStock: { isin: string; name: string; monthsUntilPossible: number | null } | null;
  subscription: SubscriptionStatus;
  portfolioBefore: PortfolioSnapshot;
  portfolioAfter: PortfolioSnapshot;
  totalContributionsCents: Cents;
  concentration: ConcentrationAlert[];
  outOfReach: OutOfReach[];
  trace: string[];
}

export class EngineError extends Error {}

const SIMULATION_HORIZON_MONTHS = 36;

function monthKey(date: IsoDate): string {
  return date.slice(0, 7);
}

function toSuggested(inst: Instrument, sized: SizedOrder, quote: Quote): SuggestedOrder {
  return {
    isin: inst.isin,
    ticker: inst.ticker,
    name: inst.name,
    qty: sized.qty,
    limitPriceE4: sized.limitPriceE4,
    amountCents: sized.amountCents,
    feeCents: sized.fee.fee,
    feeBp: sized.fee.feeBp,
    feeCappedByLaw: sized.fee.cappedByLaw,
    totalCents: sized.totalCents,
    quote,
  };
}

function snapshotWith(
  orders: ExecutedOrder[],
  instruments: Map<string, Instrument>,
  prices: Map<string, PriceE4>,
  cashCents: Cents,
): PortfolioSnapshot {
  return valuePortfolio(computePositions(orders), instruments, prices, cashCents);
}

/** Choisit l'action candidate selon le mode (rotation ou rééquilibrage). */
export function pickCandidate(
  plan: PlanSettings,
  orders: ExecutedOrder[],
  instruments: Map<string, Instrument>,
  snapshot: PortfolioSnapshot,
  trace: string[],
): string | null {
  const rotation = plan.rotation.filter((isin) => instruments.get(isin)?.kind === "stock");
  if (rotation.length === 0) {
    trace.push("Liste d'actions vide : aucune action candidate.");
    return null;
  }
  const stockLines = snapshot.lines.filter((l) => l.kind === "stock");

  if (plan.selectionMode === "rebalance") {
    const targets = Object.entries(plan.targetWeightsInStocksBp);
    const heldIsins = new Set(stockLines.map((l) => l.isin));
    const missing = rotation.filter((isin) => plan.targetWeightsInStocksBp[isin] !== undefined && !heldIsins.has(isin));
    if (missing.length > 0) {
      trace.push(`Rééquilibrage : poche incomplète (${heldIsins.size}/${targets.length} lignes), nouvelle idée : ${missing[0]}.`);
      return missing[0] ?? null;
    }
    let best: { isin: string; gap: number } | null = null;
    for (const [isin, target] of targets) {
      const line = stockLines.find((l) => l.isin === isin);
      const share = shareBp(line?.valueCents ?? 0, snapshot.stocksValueCents);
      const gap = target - share;
      if (best === null || gap > best.gap) best = { isin, gap };
    }
    if (best) trace.push(`Rééquilibrage : ${best.isin} est la plus en dessous de sa cible (${formatBp(best.gap)}).`);
    return best?.isin ?? rotation[0] ?? null;
  }

  // Rotation : la valeur qui suit la dernière action achetée dans la liste.
  const lastBought = orders
    .filter((o) => o.side === "buy" && rotation.includes(o.isin))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    .at(-1);
  const idx = lastBought ? (rotation.indexOf(lastBought.isin) + 1) % rotation.length : 0;
  const isin = rotation[idx] ?? null;
  trace.push(
    lastBought
      ? `Rotation : dernier achat ${lastBought.isin}, valeur suivante ${isin}.`
      : `Rotation : premier achat, valeur ${isin}.`,
  );
  return isin;
}

interface StockSizing {
  sized: SizedOrder | null;
  checks: RuleCheck[];
}

/** Plus grande quantité qui respecte toutes les règles ; sinon le diagnostic de la plus petite tentative. */
function sizeStock(
  inst: Instrument,
  limitE4: PriceE4,
  budget: Cents,
  snapshot: PortfolioSnapshot,
  rules: PortfolioRules,
  plan: PlanSettings,
  ordersThisMonth: number,
  feeOverride: boolean,
  fees: FeeSchedule,
): StockSizing {
  const max = maxAffordable(budget, limitE4, fees);
  const base = { instrument: inst, snapshot, rules, allowedMarkets: plan.allowedMarkets, ordersThisMonth, feeThresholdOverride: feeOverride };
  if (!max) return { sized: null, checks: checkStockPurchase({ ...base, order: null }) };
  let lastChecks: RuleCheck[] = [];
  for (let q = max.qty; q >= 1; q -= 1) {
    const sized = q === max.qty ? max : costOf(q, limitE4, fees);
    const checks = checkStockPurchase({ ...base, order: sized });
    if (failedChecks(checks).length === 0) return { sized, checks };
    lastChecks = checks;
  }
  return { sized: null, checks: lastChecks };
}

export function buildMonthlySheet(input: MonthlyInput): MonthlySheet {
  const { date, params } = input;
  const trace: string[] = [];
  const schedule = params.get("fees.schedule", date);
  const rules = params.get("rules.portfolio", date);
  const plan = params.get("plan.settings", date);
  const keys = ["fees.schedule", "rules.portfolio", "plan.settings", "tax.pea"] as const;
  const paramsUsed = keys.map((k) => {
    const p = params.resolve(k, date);
    return { key: p.key, validFrom: p.validFrom, source: p.source, confirmed: p.confirmed };
  });
  const unconfirmedParams = paramsUsed.filter((p) => !p.confirmed).map((p) => p.key);

  const instruments = new Map(input.instruments.map((i) => [i.isin, i]));
  const prices = new Map(Object.entries(input.quotes).map(([isin, q]) => [isin, q.priceE4]));
  const orders = input.orders.filter((o) => o.date <= date);

  // Espèces : on ajoute le versement du mois s'il n'est pas encore enregistré.
  const month = monthKey(date);
  const hasContribution = input.cash.some((m) => m.kind === "contribution" && monthKey(m.date) === month);
  const plannedContributionAddedCents = hasContribution ? 0 : plan.monthlyContributionCents;
  const cashBeforeCents = cashBalance(input.cash, date) + plannedContributionAddedCents;
  if (plannedContributionAddedCents > 0) {
    trace.push(`Versement de ${formatEur(plannedContributionAddedCents)} du mois pas encore enregistré : il est compté comme prévu.`);
  }

  const portfolioBefore = snapshotWith(orders, instruments, prices, cashBeforeCents);
  const ordersThisMonthBefore = orders.filter((o) => monthKey(o.date) === month).length;
  const year = date.slice(0, 4);
  const ordersThisYear = orders.filter((o) => o.date.slice(0, 4) === year).length;
  const monthsLeft = 12 - Number(date.slice(5, 7)) + 1;

  // 1. ETF cœur
  const core = instruments.get(plan.coreIsin);
  const coreQuote = input.quotes[plan.coreIsin];
  if (!core) throw new EngineError(`ETF cœur inconnu : ${plan.coreIsin}`);
  if (!coreQuote) throw new EngineError(`pas de cours pour l'ETF cœur ${core.name}`);
  if (!core.pea.eligible) throw new EngineError(`l'ETF cœur ${core.name} n'est pas éligible au PEA`);

  let etfOrder: SuggestedOrder | null = null;
  let etfReason: string;
  const target = Math.min(Math.max(plan.coreTargetCents, plan.coreTargetMinCents), plan.coreTargetMaxCents);
  if (ordersThisMonthBefore >= rules.maxOrdersPerMonth) {
    etfReason = `déjà ${ordersThisMonthBefore} ordre(s) ce mois-ci`;
  } else {
    const coreLimit = limitPrice(coreQuote.priceE4, rules.limitMarginBp, core.tickE4);
    const sized = sizeCoreOrder(target, cashBeforeCents, coreLimit, schedule);
    if (sized) {
      etfOrder = toSuggested(core, sized, coreQuote);
      etfReason = `${sized.qty} part(s) à ${formatPrice(coreLimit)} au plus pour une cible de ${formatEur(target)}`;
    } else {
      etfReason = `une part à ${formatPrice(coreLimit)} dépasse la cible ou les espèces disponibles`;
    }
  }
  trace.push(`ETF cœur : ${etfReason}.`);

  // Portefeuille après l'ordre ETF (simulé)
  const etfVirtual: ExecutedOrder[] = etfOrder
    ? [{ id: "virtual-etf", date, isin: core.isin, side: "buy", qty: etfOrder.qty, priceE4: etfOrder.limitPriceE4, feeCents: etfOrder.feeCents }]
    : [];
  const kittyAfterEtf = cashBeforeCents - (etfOrder?.totalCents ?? 0);
  const afterEtf = snapshotWith([...orders, ...etfVirtual], instruments, prices, kittyAfterEtf);
  const ordersThisMonth = ordersThisMonthBefore + etfVirtual.length;

  const monthlySatelliteEstimateCents = plan.monthlyContributionCents - (etfOrder?.totalCents ?? 0);
  trace.push(`Cagnotte satellite disponible : ${formatEur(kittyAfterEtf)} (apport estimé ${formatEur(monthlySatelliteEstimateCents)} par mois).`);

  // 2. Abonnement
  const subscription = subscriptionStatus(schedule, ordersThisYear + etfVirtual.length, monthsLeft, rules.maxOrdersPerMonth);
  const feeOverride = skippingOrderLosesWaiver({ ...subscription, maxStillPossible: subscription.maxStillPossible - etfVirtual.length });
  if (feeOverride) {
    trace.push(
      `Ne pas passer d'ordre action ce mois-ci rendrait l'exonération d'abonnement (${formatEur(subscription.costIfNotWaived)}) impossible : le seuil de frais est levé.`,
    );
  }

  const yearCtx: YearOrdersContext = { date, ordersThisYear: ordersThisYear + etfVirtual.length };

  // 3. Action
  let stock: StockDecision;
  const candidateIsin = pickCandidate(plan, orders, instruments, afterEtf, trace);
  const candidate = candidateIsin ? instruments.get(candidateIsin) : undefined;
  const candQuote = candidateIsin ? input.quotes[candidateIsin] : undefined;
  let stockVirtual: ExecutedOrder[] = [];

  if (!candidate || !candQuote) {
    stock = {
      kind: "wait",
      candidateIsin: candidateIsin,
      candidateName: candidate?.name ?? null,
      reason: !candidate ? "aucune action candidate" : `pas de cours pour ${candidate.name}`,
      checks: [],
      monthsUntilPossible: null,
    };
  } else {
    const limitE4 = limitPrice(candQuote.priceE4, rules.limitMarginBp, candidate.tickE4);
    const { sized, checks } = sizeStock(candidate, limitE4, kittyAfterEtf, afterEtf, rules, plan, ordersThisMonth, feeOverride, schedule);
    if (sized) {
      const order = toSuggested(candidate, sized, candQuote);
      stock = { kind: "buy", order, checks, reason: `${sized.qty} ${candidate.name} à ${formatPrice(limitE4)} au plus` };
      stockVirtual = [{ id: "virtual-stock", date, isin: candidate.isin, side: "buy", qty: sized.qty, priceE4: limitE4, feeCents: sized.fee.fee }];
    } else {
      const failed = failedChecks(checks);
      const months = monthsUntilPossible(candidate, limitE4, afterEtf, kittyAfterEtf, monthlySatelliteEstimateCents, plan, rules, schedule, yearCtx);
      stock = {
        kind: "wait",
        candidateIsin: candidate.isin,
        candidateName: candidate.name,
        reason: failed.map((c) => c.detail).join(" ; ") || "achat impossible",
        checks,
        monthsUntilPossible: months,
      };
    }
    trace.push(`Action : ${stock.kind === "buy" ? stock.reason : "attendre, " + stock.reason}.`);
  }

  const kittyAfterCents = kittyAfterEtf - (stock.kind === "buy" ? stock.order.totalCents : 0);
  const portfolioAfter = snapshotWith([...orders, ...etfVirtual, ...stockVirtual], instruments, prices, kittyAfterCents);

  // 4. Prochaine action prévue
  let nextStock: MonthlySheet["nextStock"] = null;
  if (stock.kind === "wait" && stock.candidateIsin && stock.candidateName) {
    nextStock = { isin: stock.candidateIsin, name: stock.candidateName, monthsUntilPossible: stock.monthsUntilPossible };
  } else if (stock.kind === "buy") {
    const nextTrace: string[] = [];
    const nextIsin = pickCandidate(plan, [...orders, ...stockVirtual], instruments, portfolioAfter, nextTrace);
    const nextInst = nextIsin ? instruments.get(nextIsin) : undefined;
    const nextQuote = nextIsin ? input.quotes[nextIsin] : undefined;
    if (nextInst && nextQuote) {
      const lim = limitPrice(nextQuote.priceE4, rules.limitMarginBp, nextInst.tickE4);
      nextStock = {
        isin: nextInst.isin,
        name: nextInst.name,
        monthsUntilPossible: monthsUntilPossible(nextInst, lim, portfolioAfter, kittyAfterCents, monthlySatelliteEstimateCents, plan, rules, schedule, { ...yearCtx, ordersThisYear: yearCtx.ordersThisYear + 1 }),
      };
    }
  }

  // 5. Titres hors de portée
  const reachableCents = kittyAfterCents + rules.affordabilityHorizonMonths * Math.max(monthlySatelliteEstimateCents, 0);
  const outOfReach: OutOfReach[] = [];
  for (const isin of plan.rotation) {
    const inst = instruments.get(isin);
    const q = input.quotes[isin];
    if (!inst || !q || inst.kind !== "stock") continue;
    const one = costOf(1, limitPrice(q.priceE4, rules.limitMarginBp, inst.tickE4), schedule);
    if (one.totalCents > reachableCents) {
      outOfReach.push({ isin, name: inst.name, oneShareCostCents: one.totalCents, reachableCents });
    }
  }

  // 6. Concentration
  const concentration = concentrationAlerts(portfolioAfter, rules, instruments);

  return {
    date,
    paramsUsed,
    unconfirmedParams,
    cashBeforeCents,
    plannedContributionAddedCents,
    etf: { order: etfOrder, reason: etfReason },
    stock,
    kittyAfterCents,
    monthlySatelliteEstimateCents,
    nextStock,
    subscription,
    portfolioBefore,
    portfolioAfter,
    totalContributionsCents: totalContributions(input.cash, date) + plannedContributionAddedCents,
    concentration,
    outOfReach,
    trace,
  };
}

/** Contexte d'ordres de l'année, pour savoir si l'exonération d'abonnement impose de passer l'ordre action. */
export interface YearOrdersContext {
  /** Date du calcul en cours. */
  date: IsoDate;
  /** Ordres de l'année civile de `date`, l'ordre ETF du mois compris. */
  ordersThisYear: number;
}

/** Mois `m` après `date` (AAAA-MM). */
function monthAfter(date: IsoDate, m: number): { year: number; month: number } {
  const y = Number(date.slice(0, 4));
  const mo = Number(date.slice(5, 7)) - 1 + m;
  return { year: y + Math.floor(mo / 12), month: (mo % 12) + 1 };
}

/**
 * Dans combien de mois l'achat d'au moins une action devient possible, à prix constants,
 * en supposant chaque mois le même ordre ETF, le même apport à la cagnotte, et aucun ordre action d'ici là.
 */
export function monthsUntilPossible(
  inst: Instrument,
  limitE4: PriceE4,
  snapshot: PortfolioSnapshot,
  kitty: Cents,
  monthlySatellite: Cents,
  plan: PlanSettings,
  rules: PortfolioRules,
  schedule: FeeSchedule,
  year: YearOrdersContext,
  startAt = 1,
): number | null {
  const monthlyEtf = plan.monthlyContributionCents - monthlySatellite;
  const startYear = Number(year.date.slice(0, 4));
  let ordersInYear = year.ordersThisYear;
  let currentYear = startYear;
  for (let m = 1; m <= SIMULATION_HORIZON_MONTHS; m += 1) {
    const { year: y, month } = monthAfter(year.date, m);
    if (y !== currentYear) {
      currentYear = y;
      ordersInYear = 0;
    }
    ordersInYear += monthlyEtf > 0 ? 1 : 0;
    if (m < startAt) {
      ordersInYear += 1; // mois où l'on suppose l'achat déjà fait
      continue;
    }
    const cash = kitty + m * monthlySatellite;
    const etfValue = snapshot.etfValueCents + m * monthlyEtf;
    const total = snapshot.stocksValueCents + etfValue + cash;
    const simulated: PortfolioSnapshot = {
      ...snapshot,
      cashCents: cash,
      etfValueCents: etfValue,
      totalValueCents: total,
      investedValueCents: total - cash,
      etfWeightBp: shareBp(etfValue, total),
      stocksWeightBp: shareBp(snapshot.stocksValueCents, total),
      cashWeightBp: shareBp(cash, total),
      lines: snapshot.lines.map((l) => ({ ...l, weightBp: shareBp(l.valueCents, total) })),
    };
    const status = subscriptionStatus(schedule, ordersInYear, 12 - month + 1, rules.maxOrdersPerMonth);
    const override = skippingOrderLosesWaiver({ ...status, maxStillPossible: status.maxStillPossible - 1 });
    const sizing = sizeStock(inst, limitE4, cash, simulated, rules, plan, 1, override, schedule);
    if (sizing.sized) return m;
  }
  return null;
}

export function concentrationAlerts(
  snapshot: PortfolioSnapshot,
  rules: PortfolioRules,
  instruments: Map<string, Instrument>,
): ConcentrationAlert[] {
  const alerts: ConcentrationAlert[] = [];
  for (const l of snapshot.lines) {
    if (l.kind === "stock" && l.weightBp > rules.maxWeightPerStockBp) {
      alerts.push({
        level: "warning",
        message: `${instruments.get(l.isin)?.name ?? l.isin} pèse ${formatBp(l.weightBp)} du PEA (maximum ${formatBp(rules.maxWeightPerStockBp)}).`,
      });
    }
  }
  if (snapshot.stocksWeightBp > rules.maxStocksTotalBp) {
    alerts.push({
      level: "warning",
      message: `Les actions pèsent ${formatBp(snapshot.stocksWeightBp)} du PEA (maximum ${formatBp(rules.maxStocksTotalBp)}).`,
    });
  }
  const coreMin = 10_000 - rules.maxStocksTotalBp;
  if (snapshot.totalValueCents > 0 && snapshot.etfWeightBp < coreMin) {
    alerts.push({
      level: "info",
      message: `L'ETF cœur pèse ${formatBp(snapshot.etfWeightBp)} du PEA, sous l'objectif de ${formatBp(coreMin)} (espèces : ${formatBp(snapshot.cashWeightBp)}).`,
    });
  }
  return alerts;
}

/** Valeur d'une ligne au cours donné, utilitaire pour l'affichage. */
export function valueAt(qty: number, priceE4: PriceE4): Cents {
  return lineAmount(qty, priceE4);
}
