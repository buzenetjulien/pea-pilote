import { describe, expect, it } from "vitest";
import { buildMonthlySheet, exportOrdersCsv, parseOrdersCsv, reconcile, renderSheet, type ExecutedOrder } from "../src";
import { ACA, byIsin, DCAM, instruments, storeWith, TTE } from "./fixtures";

describe("CSV", () => {
  const orders: ExecutedOrder[] = [
    { id: "1", date: "2026-12-20", isin: DCAM, side: "buy", qty: 25, priceE4: 50_125, feeCents: 99 },
    { id: "2", date: "2027-01-20", isin: ACA, side: "buy", qty: 1, priceE4: 160_000, feeCents: 8 },
  ];

  it("exporte puis réimporte à l'identique", () => {
    const csv = exportOrdersCsv(orders);
    expect(csv.split("\n")[1]).toBe("2026-12-20;FR001400U5Q4;achat;25;5,0125;0,99");
    const parsed = parseOrdersCsv(csv);
    expect(parsed.errors).toEqual([]);
    expect(parsed.orders).toEqual(orders.map(({ id: _id, ...o }) => o));
  });

  it("signale les lignes invalides", () => {
    const parsed = parseOrdersCsv("date;isin;sens;quantite;cours;frais\n2026-12-20;FR001400U5Q4;achat;2,5;5;0,99\n20/12/2026;X;achat;1;5;1");
    expect(parsed.orders).toEqual([]);
    expect(parsed.errors.map((e) => e.line)).toEqual([2, 3]);
  });
});

describe("fiche rendue", () => {
  it("contient les sections attendues et le rappel réglementaire", () => {
    const q = (p: number) => ({ priceE4: p, asOf: "2026-12-19", source: "test", delay: "clôture" });
    const sheet = buildMonthlySheet({
      date: "2026-12-20", params: storeWith({ plan: { rotation: [ACA, TTE] } }), instruments, orders: [], cash: [],
      quotes: { [DCAM]: q(50_000), [ACA]: q(160_000), [TTE]: q(550_000) },
    });
    const r = renderSheet(sheet, { instruments: byIsin, marketContext: ["EUR/USD 1,08 (BCE, 19/12/2026)."], upcoming: [] });
    expect(r.subject).toBe("Fiche d'ordre du 20 décembre 2026 — 25 DCAM, action : attendre");
    expect(r.sections.map((s) => s.title)).toEqual([
      "Contexte de marché", "Ordre n°1 — ETF cœur", "Ordre n°2 — Action", "État du portefeuille",
      "Cagnotte satellite", "À surveiller ce mois-ci", "Paramètres à confirmer", "Rappels",
    ]);
    expect(r.text).toContain("prix limite : 5,025 €");
    expect(r.text).toContain("pas un conseil en investissement personnalisé");
    expect(r.html).not.toContain("<script");
  });

  it("rapproche suggestion et exécution", () => {
    const q = (p: number) => ({ priceE4: p, asOf: "2026-12-19", source: "test", delay: "clôture" });
    const sheet = buildMonthlySheet({
      date: "2026-12-20", params: storeWith({ plan: { rotation: [ACA] } }), instruments, orders: [], cash: [],
      quotes: { [DCAM]: q(50_000), [ACA]: q(160_000) },
    });
    const lines = reconcile([sheet.etf.order!], [{ id: "x", date: "2026-12-22", isin: DCAM, side: "buy", qty: 25, priceE4: 50_100, feeCents: 99 }]);
    expect(lines[0]).toMatchObject({ suggestedQty: 25, executedQty: 25, executedTotalCents: 12_624, differenceCents: 12_624 - 12_662 });
  });
});
