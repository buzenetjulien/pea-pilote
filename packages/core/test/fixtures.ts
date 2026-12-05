import { DEFAULT_INSTRUMENTS, DEFAULT_PARAMS, ParamStore, type DatedParam, type FeeSchedule, type Instrument, type PlanSettings, type PortfolioRules } from "../src";

export const intégral: FeeSchedule = {
  name: "test",
  tiers: [
    { upToCents: 110_000, rateBp: 0, fixedCents: 0, minCents: 99 },
    { upToCents: null, rateBp: 9, fixedCents: 0, minCents: 99 },
  ],
  legalCapBp: null,
  subscriptionCentsPerYear: 10_140,
  subscriptionWaiverMinOrders: 24,
  custodyBpPerYear: 0,
  custodyPerLineCentsPerYear: 0,
};

export const rules: PortfolioRules = {
  maxWeightPerStockBp: 800,
  maxStocksTotalBp: 3_000,
  maxSectorInStocksBp: 4_000,
  sameSectorAllowedFromLines: 4,
  maxOrdersPerMonth: 2,
  feeThresholdBp: 100,
  limitMarginBp: 50,
  affordabilityHorizonMonths: 3,
};

/**
 * Plan des premiers tests (ETF cœur DCAM à 130 €, rotation) : les tests du moteur restent indépendants
 * des valeurs par défaut, qui suivent la stratégie de Julien.
 */
export const LEGACY_PLAN: Partial<PlanSettings> = {
  coreIsin: "FR001400U5Q4",
  coreTargetCents: 13_000,
  selectionMode: "rotation",
  secondOrderTargetsBp: {},
  secondOrderFallback: "none",
};

export function storeWith(overrides: { fees?: Partial<FeeSchedule>; rules?: Partial<PortfolioRules>; plan?: Partial<PlanSettings> } = {}): ParamStore {
  const params: DatedParam[] = DEFAULT_PARAMS.map((p) => {
    if (p.key === "fees.schedule") return { ...p, value: { ...intégral, ...overrides.fees } };
    if (p.key === "rules.portfolio") return { ...p, value: { ...rules, ...overrides.rules } };
    if (p.key === "plan.settings") return { ...p, value: { ...(p.value as PlanSettings), ...LEGACY_PLAN, ...overrides.plan } };
    return p;
  });
  return new ParamStore(params);
}

export const instruments: Instrument[] = DEFAULT_INSTRUMENTS;
export const byIsin = new Map(instruments.map((i) => [i.isin, i]));
export function inst(isin: string): Instrument {
  const i = byIsin.get(isin);
  if (!i) throw new Error(isin);
  return i;
}

export const DCAM = "FR001400U5Q4";
export const ACA = "FR0000045072";
export const TTE = "FR0000120271";
export const SAN = "FR0000120578";
export const DG = "FR0000125486";
export const SU = "FR0000121972";
export const AI = "FR0000120073";
export const MC = "FR0000121014";
export const SAP = "DE0007164600";
export const WPEA = "IE0002XZSHO1";
export const PAEEM = "FR0013412020";
export const DSY = "FR0014003TT8";
export const STM = "NL0000226223";
