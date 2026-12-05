import { describe, expect, it } from "vitest";
import { limitPrice, maxAffordable, sizeCoreOrder } from "../src";
import { intégral } from "./fixtures";

describe("prix limite", () => {
  it("ajoute 0,5 % et arrondit au pas supérieur", () => {
    expect(limitPrice(50_000, 50, 10)).toBe(50_250); // 5,00 € → 5,025 €
    expect(limitPrice(50_123, 50, 10)).toBe(50_380); // 5,0374 → 5,038
    expect(limitPrice(1_000_000, 50, 100)).toBe(1_005_000);
  });
});

describe("ETF cœur", () => {
  it("achète des parts entières sans dépasser la cible", () => {
    const o = sizeCoreOrder(13_000, 20_000, 50_250, intégral);
    expect(o?.qty).toBe(25); // 25 × 5,025 = 125,63 €
    expect(o?.amountCents).toBe(12_563);
    expect(o?.fee.fee).toBe(99);
    expect(o?.totalCents).toBe(12_662);
  });

  it("réduit la quantité si les espèces ne couvrent pas les frais", () => {
    const o = sizeCoreOrder(13_000, 12_600, 50_250, intégral);
    expect(o?.qty).toBe(24);
    expect(o!.totalCents).toBeLessThanOrEqual(12_600);
  });

  it("renvoie null si une part dépasse la cible", () => {
    expect(sizeCoreOrder(13_000, 20_000, 1_400_000, intégral)).toBeNull();
  });
});

describe("cagnotte", () => {
  it("trouve la plus grande quantité finançable frais compris", () => {
    const o = maxAffordable(7_338, 1_600_000, intégral); // 73,38 € pour une action à 160 €
    expect(o).toBeNull();
    const o2 = maxAffordable(32_100, 1_600_000, intégral);
    expect(o2?.qty).toBe(2); // 320 € + 0,99 € > 321 € ? 320,99 ≤ 321
    expect(o2?.totalCents).toBe(32_099);
  });
});
