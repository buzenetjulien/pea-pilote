/**
 * Frais de courtage, abonnement et droits de garde.
 */
import { applyBp, assertInt, shareBp, type Bp, type Cents } from "./money";
import type { FeeSchedule } from "./params";

export interface BrokerageFee {
  fee: Cents;
  /** Frais selon le barème, avant plafond légal. */
  scheduleFee: Cents;
  /** Vrai si le plafond légal a réduit les frais. */
  cappedByLaw: boolean;
  /** Frais en pb du montant de l'ordre. */
  feeBp: Bp;
}

/** Frais de courtage d'un ordre de `amount` centimes. */
export function brokerageFee(amount: Cents, schedule: FeeSchedule): BrokerageFee {
  assertInt(amount, "montant de l'ordre");
  if (amount <= 0) throw new RangeError("le montant de l'ordre doit être positif");
  const tier = schedule.tiers.find((t) => t.upToCents === null || amount <= t.upToCents);
  if (!tier) throw new RangeError(`aucune tranche du barème « ${schedule.name} » pour ${amount} centimes`);
  const scheduleFee = Math.max(tier.minCents, tier.fixedCents + applyBp(amount, tier.rateBp));
  let fee = scheduleFee;
  let cappedByLaw = false;
  if (schedule.legalCapBp !== null) {
    const cap = applyBp(amount, schedule.legalCapBp);
    if (cap < fee) {
      fee = cap;
      cappedByLaw = true;
    }
  }
  return { fee, scheduleFee, cappedByLaw, feeBp: shareBp(fee, amount) };
}

export interface SubscriptionStatus {
  ordersSoFar: number;
  required: number | null;
  /** Ordres maximum encore possibles dans l'année, ce mois-ci compris. */
  maxStillPossible: number;
  /** L'exonération est déjà acquise. */
  waived: boolean;
  /** L'exonération est encore atteignable si tous les ordres possibles sont passés. */
  reachable: boolean;
  /** Abonnement dû si l'exonération n'est pas obtenue. */
  costIfNotWaived: Cents;
}

/**
 * Situation de l'abonnement annuel.
 * @param ordersSoFar ordres déjà exécutés dans l'année civile
 * @param monthsLeftIncludingCurrent mois restants dans l'année, le mois en cours compris
 * @param maxOrdersPerMonth plafond d'ordres mensuels fixé par les règles
 */
export function subscriptionStatus(
  schedule: FeeSchedule,
  ordersSoFar: number,
  monthsLeftIncludingCurrent: number,
  maxOrdersPerMonth: number,
): SubscriptionStatus {
  const required = schedule.subscriptionWaiverMinOrders;
  const maxStillPossible = ordersSoFar + monthsLeftIncludingCurrent * maxOrdersPerMonth;
  const waived = required !== null && ordersSoFar >= required;
  const reachable = required !== null && maxStillPossible >= required;
  return {
    ordersSoFar,
    required,
    maxStillPossible,
    waived,
    reachable,
    costIfNotWaived: schedule.subscriptionCentsPerYear,
  };
}

/**
 * Vrai si renoncer à un ordre ce mois-ci rendrait l'exonération d'abonnement impossible,
 * alors qu'elle est encore atteignable en le passant.
 */
export function skippingOrderLosesWaiver(status: SubscriptionStatus): boolean {
  if (status.required === null || status.waived || !status.reachable) return false;
  return status.maxStillPossible - 1 < status.required;
}

/** Droits de garde annuels estimés pour une valeur de portefeuille et un nombre de lignes. */
export function annualCustodyFee(schedule: FeeSchedule, portfolioValue: Cents, lines: number): Cents {
  assertInt(lines, "nombre de lignes");
  return applyBp(portfolioValue, schedule.custodyBpPerYear) + lines * schedule.custodyPerLineCentsPerYear;
}

export interface AnnualCost {
  brokerage: Cents;
  subscription: Cents;
  custody: Cents;
  total: Cents;
  /** Coût total en pb des versements de l'année. */
  totalBpOfContributions: Bp;
}

/** Coût annuel total : courtage des ordres, abonnement si non exonéré, droits de garde. */
export function annualCost(
  schedule: FeeSchedule,
  orderAmounts: Cents[],
  contributions: Cents,
  portfolioValue: Cents,
  lines: number,
): AnnualCost {
  const brokerage = orderAmounts.reduce((sum, a) => sum + brokerageFee(a, schedule).fee, 0);
  const waived =
    schedule.subscriptionWaiverMinOrders !== null && orderAmounts.length >= schedule.subscriptionWaiverMinOrders;
  const subscription = waived ? 0 : schedule.subscriptionCentsPerYear;
  const custody = annualCustodyFee(schedule, portfolioValue, lines);
  const total = brokerage + subscription + custody;
  return { brokerage, subscription, custody, total, totalBpOfContributions: shareBp(total, contributions) };
}
