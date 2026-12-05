import { describe, expect, it } from "vitest";
import { cashBalance, cashMovementForOrder, computePositions, PortfolioError, validateOrder, valuePortfolio, type ExecutedOrder } from "../src";
import { ACA, byIsin, DCAM, inst } from "./fixtures";

const o = (id: string, date: string, isin: string, side: "buy" | "sell", qty: number, priceE4: number, feeCents: number): ExecutedOrder =>
  ({ id, date, isin, side, qty, priceE4, feeCents });

describe("portefeuille", () => {
  it("calcule le prix de revient moyen frais compris", () => {
    const pos = computePositions([
      o("1", "2026-12-20", DCAM, "buy", 25, 50_000, 99),
      o("2", "2027-01-20", DCAM, "buy", 24, 52_000, 99),
    ]).get(DCAM)!;
    expect(pos.qty).toBe(49);
    expect(pos.costBasisCents).toBe(12_500 + 99 + 12_480 + 99);
    expect(pos.unitCostE4).toBe(51_384); // 251,78 € / 49 = 5,1384 €
  });

  it("répartit le coût à la vente et calcule la plus-value réalisée", () => {
    const pos = computePositions([
      o("1", "2026-12-20", ACA, "buy", 10, 160_000, 99),
      o("2", "2027-03-20", ACA, "sell", 4, 180_000, 99),
    ]).get(ACA)!;
    expect(pos.qty).toBe(6);
    // coût 160,99 € ; 4/10 retirés = 64,40 € ; produit net 72 - 0,99 = 71,01 €
    expect(pos.realizedGainCents).toBe(7_101 - 6_440);
    expect(pos.costBasisCents).toBe(16_099 - 6_440);
  });

  it("tient le grand livre d'espèces", () => {
    const buy = o("1", "2026-12-20", DCAM, "buy", 25, 50_000, 99);
    const cash = [
      { date: "2026-12-18", kind: "contribution" as const, amountCents: 20_000 },
      cashMovementForOrder(buy),
    ];
    expect(cash[1]!.amountCents).toBe(-12_599);
    expect(cashBalance(cash)).toBe(7_401);
    expect(cashBalance(cash, "2026-12-19")).toBe(20_000);
  });

  it("refuse un titre non éligible au PEA", () => {
    const bad = { ...inst(ACA), pea: { eligible: false, source: "siège hors UE", checkedAt: "2026-12-05" } };
    expect(() => validateOrder(o("x", "2026-12-20", ACA, "buy", 1, 160_000, 99), bad, 0)).toThrow(PortfolioError);
  });

  it("refuse les fractions et la vente à découvert", () => {
    expect(() => validateOrder(o("x", "2026-12-20", ACA, "buy", 1.5, 160_000, 99), inst(ACA), 0)).toThrow();
    expect(() => validateOrder(o("x", "2026-12-20", ACA, "sell", 2, 160_000, 99), inst(ACA), 1)).toThrow(PortfolioError);
    expect(() => validateOrder(o("x", "2026-12-20", ACA, "buy", 0, 160_000, 99), inst(ACA), 0)).toThrow(PortfolioError);
  });

  it("valorise et calcule les poids", () => {
    const positions = computePositions([
      o("1", "2026-12-20", DCAM, "buy", 30, 50_000, 99),
      o("2", "2026-12-20", ACA, "buy", 2, 160_000, 99),
    ]);
    const snap = valuePortfolio(positions, byIsin, new Map([[DCAM, 50_000], [ACA, 170_000]]), 3_000);
    expect(snap.totalValueCents).toBe(15_000 + 3_400 + 3_000);
    expect(snap.etfWeightBp).toBe(7_009);
    expect(snap.stocksWeightBp).toBe(1_589);
    expect(snap.lines.find((l) => l.isin === ACA)!.unrealizedGainCents).toBe(3_400 - 3_299);
  });
});
