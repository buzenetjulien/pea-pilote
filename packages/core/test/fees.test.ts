import { describe, expect, it } from "vitest";
import { annualCost, brokerageFee, skippingOrderLosesWaiver, subscriptionStatus } from "../src";
import { intégral } from "./fixtures";

describe("courtage", () => {
  it("applique le minimum de 0,99 € sur un petit ordre", () => {
    const f = brokerageFee(13_000, intégral);
    expect(f.fee).toBe(99);
    expect(f.feeBp).toBe(76); // 0,76 %
    expect(f.cappedByLaw).toBe(false);
  });

  it("applique 0,09 % au-delà de 1 100 €", () => {
    expect(brokerageFee(500_000, intégral).fee).toBe(450); // 4,50 € pour 5 000 €
    expect(brokerageFee(110_000, intégral).fee).toBe(99); // borne incluse dans la première tranche
    expect(brokerageFee(110_001, intégral).fee).toBe(99); // 0,99 € = max(min, 0,99)
  });

  it("plafonne au taux légal quand il est activé", () => {
    const capped = { ...intégral, legalCapBp: 50 };
    const f = brokerageFee(7_000, capped);
    expect(f.scheduleFee).toBe(99);
    expect(f.fee).toBe(35); // 0,5 % de 70 €
    expect(f.cappedByLaw).toBe(true);
    expect(brokerageFee(500_000, capped).fee).toBe(450); // le plafond ne joue pas
  });

  it("refuse un montant nul", () => {
    expect(() => brokerageFee(0, intégral)).toThrow();
  });
});

describe("abonnement", () => {
  it("est offert à partir de 24 ordres", () => {
    expect(subscriptionStatus(intégral, 24, 1, 2).waived).toBe(true);
    expect(subscriptionStatus(intégral, 23, 1, 2).waived).toBe(false);
  });

  it("détecte quand sauter un ordre fait perdre l'exonération", () => {
    // Décembre, 22 ordres passés : il faut les 2 ordres du mois.
    const s = subscriptionStatus(intégral, 22, 1, 2);
    expect(s.reachable).toBe(true);
    expect(skippingOrderLosesWaiver(s)).toBe(true);
    // Juin, 10 ordres : 10 + 7 × 2 = 24 tout juste, sauter un ordre fait perdre l'exonération.
    expect(skippingOrderLosesWaiver(subscriptionStatus(intégral, 10, 7, 2))).toBe(true);
    // Juin, 12 ordres : il reste de la marge.
    expect(skippingOrderLosesWaiver(subscriptionStatus(intégral, 12, 7, 2))).toBe(false);
    // Déjà hors d'atteinte : rien à protéger.
    expect(skippingOrderLosesWaiver(subscriptionStatus(intégral, 0, 2, 2))).toBe(false);
  });

  it("calcule le coût annuel total", () => {
    const orders24 = Array.from({ length: 24 }, (_, i) => (i % 2 === 0 ? 13_000 : 7_000));
    const c = annualCost(intégral, orders24, 240_000, 240_000, 3);
    expect(c.brokerage).toBe(24 * 99);
    expect(c.subscription).toBe(0);
    expect(c.total).toBe(2_376);
    const orders18 = orders24.slice(0, 18);
    const c18 = annualCost(intégral, orders18, 240_000, 240_000, 3);
    expect(c18.subscription).toBe(10_140);
    expect(c18.totalBpOfContributions).toBe(497); // 4,97 % des versements
  });
});
