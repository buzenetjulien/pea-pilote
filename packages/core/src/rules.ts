/**
 * Règles de construction du portefeuille appliquées à un achat d'action envisagé.
 */
import type { SizedOrder } from "./allocation";
import { divCeil, formatBp, shareBp, BP_PER_UNIT, type Cents } from "./money";
import type { PortfolioRules } from "./params";
import type { Instrument, PortfolioSnapshot } from "./portfolio";

export type RuleId =
  | "pea_eligibility"
  | "market_allowed"
  | "whole_shares"
  | "max_weight_per_stock"
  | "max_stocks_total"
  | "max_sector"
  | "no_same_sector_early"
  | "max_orders_per_month"
  | "fee_threshold";

export interface RuleCheck {
  rule: RuleId;
  ok: boolean;
  detail: string;
}

export interface StockPurchaseContext {
  instrument: Instrument;
  order: SizedOrder | null;
  /** Portefeuille après l'ordre ETF du mois (simulé). */
  snapshot: PortfolioSnapshot;
  rules: PortfolioRules;
  allowedMarkets: string[];
  /** Ordres déjà prévus ou passés ce mois-ci (l'ordre ETF compris). */
  ordersThisMonth: number;
  /** Vrai si l'on accepte de dépasser le seuil de frais (par ex. pour garder l'exonération d'abonnement). */
  feeThresholdOverride?: boolean;
}

/**
 * Le plafond par secteur ne peut s'appliquer que si la poche compte assez de lignes
 * pour le respecter (40 % → au moins 3 lignes). Avant, c'est la règle « pas deux actions du même secteur »
 * qui protège la diversification.
 */
export function sectorCapApplicableFromLines(rules: PortfolioRules): number {
  return divCeil(BP_PER_UNIT, rules.maxSectorInStocksBp);
}

export function checkStockPurchase(ctx: StockPurchaseContext): RuleCheck[] {
  const { instrument, order, snapshot, rules } = ctx;
  const checks: RuleCheck[] = [];

  checks.push({
    rule: "pea_eligibility",
    ok: instrument.pea.eligible,
    detail: instrument.pea.eligible
      ? `éligible PEA (vérifié le ${instrument.pea.checkedAt})`
      : `non éligible PEA (vérifié le ${instrument.pea.checkedAt})`,
  });

  const marketOk = ctx.allowedMarkets.includes(instrument.mic);
  checks.push({
    rule: "market_allowed",
    ok: marketOk,
    detail: marketOk ? `place ${instrument.mic} autorisée` : `place ${instrument.mic} non autorisée dans les paramètres`,
  });

  checks.push({
    rule: "whole_shares",
    ok: order !== null && order.qty >= 1,
    detail: order ? `${order.qty} action(s) entière(s)` : "la cagnotte ne couvre pas 1 action entière, frais compris",
  });

  const ordersOk = ctx.ordersThisMonth + 1 <= rules.maxOrdersPerMonth;
  checks.push({
    rule: "max_orders_per_month",
    ok: ordersOk,
    detail: `${ctx.ordersThisMonth + 1} ordre(s) ce mois-ci pour ${rules.maxOrdersPerMonth} maximum`,
  });

  if (!order) return checks;

  const amount: Cents = order.amountCents;
  const totalAfter = snapshot.totalValueCents - order.fee.fee;
  const current = snapshot.lines.find((l) => l.isin === instrument.isin);
  const lineAfter = (current?.valueCents ?? 0) + amount;
  const stocksAfter = snapshot.stocksValueCents + amount;

  const weightAfter = shareBp(lineAfter, totalAfter);
  checks.push({
    rule: "max_weight_per_stock",
    ok: weightAfter <= rules.maxWeightPerStockBp,
    detail: `poids de la ligne après achat ${formatBp(weightAfter)} pour ${formatBp(rules.maxWeightPerStockBp)} maximum`,
  });

  const stocksWeightAfter = shareBp(stocksAfter, totalAfter);
  checks.push({
    rule: "max_stocks_total",
    ok: stocksWeightAfter <= rules.maxStocksTotalBp,
    detail: `actions après achat ${formatBp(stocksWeightAfter)} du PEA pour ${formatBp(rules.maxStocksTotalBp)} maximum`,
  });

  const stockLines = snapshot.lines.filter((l) => l.kind === "stock");
  const linesAfter = stockLines.length + (current ? 0 : 1);
  const sector = instrument.sector ?? "inconnu";
  const sectorBefore = stockLines.filter((l) => (l.sector ?? "inconnu") === sector).reduce((s, l) => s + l.valueCents, 0);
  const sectorShare = shareBp(sectorBefore + amount, stocksAfter);
  const capFrom = sectorCapApplicableFromLines(rules);
  if (linesAfter >= capFrom) {
    checks.push({
      rule: "max_sector",
      ok: sectorShare <= rules.maxSectorInStocksBp,
      detail: `secteur ${sector} après achat ${formatBp(sectorShare)} de la poche actions pour ${formatBp(rules.maxSectorInStocksBp)} maximum`,
    });
  } else {
    checks.push({
      rule: "max_sector",
      ok: true,
      detail: `plafond sectoriel appliqué à partir de ${capFrom} lignes (la poche en comptera ${linesAfter})`,
    });
  }

  const sameSectorHeld = stockLines.some((l) => l.isin !== instrument.isin && (l.sector ?? "inconnu") === sector);
  const early = stockLines.length < rules.sameSectorAllowedFromLines;
  const isNewLine = !current;
  const dupOk = !(early && isNewLine && sameSectorHeld);
  checks.push({
    rule: "no_same_sector_early",
    ok: dupOk,
    detail: dupOk
      ? "pas de doublon de secteur"
      : `déjà une action du secteur ${sector} et moins de ${rules.sameSectorAllowedFromLines} lignes`,
  });

  const feeOk = order.fee.feeBp <= rules.feeThresholdBp;
  checks.push({
    rule: "fee_threshold",
    ok: feeOk || ctx.feeThresholdOverride === true,
    detail:
      `frais ${formatBp(order.fee.feeBp)} du montant pour ${formatBp(rules.feeThresholdBp)} maximum` +
      (!feeOk && ctx.feeThresholdOverride ? " (dépassement accepté pour garder l'exonération d'abonnement)" : ""),
  });

  return checks;
}

export function failedChecks(checks: RuleCheck[]): RuleCheck[] {
  return checks.filter((c) => !c.ok);
}
