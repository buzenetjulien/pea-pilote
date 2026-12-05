import { describe, expect, it } from "vitest";
import { buildMonthlySheet, cashMovementForOrder, type ExecutedOrder, type Quote } from "../src";
import { ACA, DCAM, instruments, MC, storeWith, TTE } from "./fixtures";

// Cours fictifs, uniquement pour les tests.
const q = (priceE4: number): Quote => ({ priceE4, asOf: "2026-12-19T17:35:00+01:00", source: "test", delay: "clôture" });
const quotes = { [DCAM]: q(50_000), [ACA]: q(160_000), [TTE]: q(550_000), [MC]: q(6_000_000) };

describe("fiche du mois", () => {
  const params = storeWith({ plan: { rotation: [ACA, TTE, MC] } });

  it("premier mois : achète l'ETF et fait attendre l'action trop lourde", () => {
    const sheet = buildMonthlySheet({ date: "2026-12-20", params, instruments, orders: [], cash: [], quotes });
    expect(sheet.plannedContributionAddedCents).toBe(20_000);
    expect(sheet.etf.order).toMatchObject({ qty: 25, limitPriceE4: 50_250, amountCents: 12_563, feeCents: 99, totalCents: 12_662 });
    expect(sheet.kittyAfterCents).toBe(7_338);
    expect(sheet.stock.kind).toBe("wait");
    if (sheet.stock.kind === "wait") {
      expect(sheet.stock.candidateIsin).toBe(ACA);
      expect(sheet.stock.checks.filter((c) => !c.ok).map((c) => c.rule)).toEqual(["max_weight_per_stock", "fee_threshold"]);
      // En janvier, l'exonération d'abonnement impose l'ordre action : achat possible dans 1 mois.
      expect(sheet.stock.monthsUntilPossible).toBe(1);
    }
    expect(sheet.unconfirmedParams).toEqual(["fees.schedule", "plan.settings"]);
    expect(sheet.outOfReach.map((o) => o.isin)).toEqual([MC]);
  });

  it("deuxième mois : lève le seuil de frais pour garder l'exonération", () => {
    const etf: ExecutedOrder = { id: "1", date: "2026-12-20", isin: DCAM, side: "buy", qty: 25, priceE4: 50_100, feeCents: 99 };
    const cash = [{ date: "2026-12-19", kind: "contribution" as const, amountCents: 20_000 }, cashMovementForOrder(etf)];
    const sheet = buildMonthlySheet({ date: "2027-01-20", params, instruments, orders: [etf], cash, quotes });
    expect(sheet.stock.kind).toBe("buy");
    if (sheet.stock.kind === "buy") {
      expect(sheet.stock.order).toMatchObject({ isin: ACA, qty: 1, limitPriceE4: 160_800, feeCents: 99 });
    }
    expect(sheet.trace.some((t) => t.includes("exonération"))).toBe(true);
    expect(sheet.nextStock?.isin).toBe(TTE);
  });

  it("applique le plafond légal de 0,5 % quand il est activé", () => {
    const capped = storeWith({ fees: { legalCapBp: 50 }, plan: { rotation: [ACA] } });
    const sheet = buildMonthlySheet({ date: "2026-12-20", params: capped, instruments, orders: [], cash: [], quotes });
    expect(sheet.etf.order).toMatchObject({ qty: 25, feeCents: 63, feeCappedByLaw: true });
  });

  it("ne passe jamais plus de 2 ordres dans le mois", () => {
    const o = (id: string, isin: string): ExecutedOrder => ({ id, date: "2027-01-05", isin, side: "buy", qty: 1, priceE4: 50_000, feeCents: 99 });
    const sheet = buildMonthlySheet({
      date: "2027-01-20", params, instruments,
      orders: [o("a", DCAM), o("b", DCAM)],
      cash: [{ date: "2027-01-02", kind: "contribution", amountCents: 50_000 }],
      quotes,
    });
    expect(sheet.etf.order).toBeNull();
    expect(sheet.stock.kind).toBe("wait");
  });

  it("refuse un ETF cœur non éligible", () => {
    const bad = instruments.map((i) => (i.isin === DCAM ? { ...i, pea: { ...i.pea, eligible: false } } : i));
    expect(() => buildMonthlySheet({ date: "2026-12-20", params, instruments: bad, orders: [], cash: [], quotes })).toThrow(/éligible/);
  });

  it("donne le même résultat pour les mêmes données (reproductible)", () => {
    const a = buildMonthlySheet({ date: "2026-12-20", params, instruments, orders: [], cash: [], quotes });
    const b = buildMonthlySheet({ date: "2026-12-20", params, instruments, orders: [], cash: [], quotes });
    expect(a).toEqual(b);
  });
});
