import { describe, expect, it } from "vitest";
import { checkStockPurchase, computePositions, costOf, failedChecks, sectorCapApplicableFromLines, valuePortfolio, type ExecutedOrder } from "../src";
import { ACA, byIsin, DCAM, DG, inst, intégral, rules, SAN, SAP, SU, TTE } from "./fixtures";

const allowed = ["XPAR", "XAMS", "XBRU", "XLIS"];

function snapshot(orders: ExecutedOrder[], prices: Record<string, number>, cash: number) {
  return valuePortfolio(computePositions(orders), byIsin, new Map(Object.entries(prices)), cash);
}
const buy = (isin: string, qty: number, priceE4: number): ExecutedOrder => ({ id: isin, date: "2027-01-20", isin, side: "buy", qty, priceE4, feeCents: 99 });

describe("règles de construction", () => {
  const big = snapshot([buy(DCAM, 400, 50_000)], { [DCAM]: 50_000 }, 30_000); // 2 000 € d'ETF + 300 € d'espèces

  it("accepte un achat conforme", () => {
    const checks = checkStockPurchase({ instrument: inst(TTE), order: costOf(2, 550_000, intégral), snapshot: big, rules, allowedMarkets: allowed, ordersThisMonth: 1 });
    expect(failedChecks(checks)).toEqual([]);
  });

  it("bloque une ligne au-delà de 8 %", () => {
    const checks = checkStockPurchase({ instrument: inst(TTE), order: costOf(4, 550_000, intégral), snapshot: big, rules, allowedMarkets: allowed, ordersThisMonth: 1 });
    expect(failedChecks(checks).map((c) => c.rule)).toEqual(["max_weight_per_stock"]);
  });

  it("bloque un 3e ordre dans le mois", () => {
    const checks = checkStockPurchase({ instrument: inst(TTE), order: costOf(2, 550_000, intégral), snapshot: big, rules, allowedMarkets: allowed, ordersThisMonth: 2 });
    expect(failedChecks(checks).map((c) => c.rule)).toContain("max_orders_per_month");
  });

  it("bloque une place non autorisée (SAP sur Xetra)", () => {
    const checks = checkStockPurchase({ instrument: inst(SAP), order: costOf(1, 2_000_000, intégral), snapshot: big, rules, allowedMarkets: allowed, ordersThisMonth: 1 });
    expect(failedChecks(checks).map((c) => c.rule)).toContain("market_allowed");
  });

  it("bloque des frais au-delà de 1 %, sauf dérogation", () => {
    const base = { instrument: inst(ACA), order: costOf(3, 160_000, intégral), snapshot: big, rules, allowedMarkets: allowed, ordersThisMonth: 1 };
    expect(failedChecks(checkStockPurchase(base)).map((c) => c.rule)).toEqual(["fee_threshold"]);
    expect(failedChecks(checkStockPurchase({ ...base, feeThresholdOverride: true }))).toEqual([]);
  });

  it("évite deux actions du même secteur tant que la poche a moins de 4 lignes", () => {
    const s = snapshot([buy(DCAM, 1_000, 50_000), buy(DG, 1, 1_100_000)], { [DCAM]: 50_000, [DG]: 1_100_000 }, 30_000);
    const checks = checkStockPurchase({ instrument: inst(SU), order: costOf(1, 2_200_000, intégral), snapshot: s, rules, allowedMarkets: allowed, ordersThisMonth: 1 });
    expect(failedChecks(checks).map((c) => c.rule)).toEqual(["no_same_sector_early"]);
  });

  it("applique le plafond sectoriel dès 3 lignes", () => {
    expect(sectorCapApplicableFromLines(rules)).toBe(3);
    const s = snapshot(
      [buy(DCAM, 2_000, 50_000), buy(DG, 1, 1_100_000), buy(TTE, 4, 550_000), buy(SAN, 3, 900_000), buy(ACA, 20, 160_000)],
      { [DCAM]: 50_000, [DG]: 1_100_000, [TTE]: 550_000, [SAN]: 900_000, [ACA]: 160_000 },
      50_000,
    );
    // Industrie : Vinci 110 € + Schneider 220 € = 330 € sur une poche de 1 140 € → 28,9 %, sous 40 %.
    // Avec 3 Schneider : 770 € sur 1 580 € → 48,7 %, au-dessus de 40 %.
    const ok = checkStockPurchase({ instrument: inst(SU), order: costOf(1, 2_200_000, intégral), snapshot: s, rules, allowedMarkets: allowed, ordersThisMonth: 1 });
    expect(failedChecks(ok)).toEqual([]);
    const tooMuch = checkStockPurchase({ instrument: inst(SU), order: costOf(3, 2_200_000, intégral), snapshot: s, rules: { ...rules, maxWeightPerStockBp: 10_000 }, allowedMarkets: allowed, ordersThisMonth: 1 });
    expect(failedChecks(tooMuch).map((c) => c.rule)).toEqual(["max_sector"]);
  });
});
