import { describe, expect, it } from "vitest";
import {
  buildMonthlySheet,
  cashMovementForOrder,
  computePositions,
  DEFAULT_PARAMS,
  rankTargets,
  reconcile,
  renderSheet,
  suggestedOrders,
  valuePortfolio,
  type CashMovement,
  type ExecutedOrder,
  type PlanSettings,
  type Quote,
  type SuggestedOrder,
} from "../src";
import { byIsin, DG, DSY, instruments, PAEEM, SAN, STM, storeWith, SU, TTE, WPEA } from "./fixtures";

// Cours du 4 décembre 2026 repris du document de stratégie, uniquement pour les tests.
const PRICES: Record<string, number> = {
  [WPEA]: 71_100, [PAEEM]: 339_900, [DSY]: 230_000, [TTE]: 810_000, [SAN]: 1_000_000, [DG]: 1_180_000, [STM]: 400_000, [SU]: 2_310_000,
};
const q = (priceE4: number): Quote => ({ priceE4, asOf: "2026-12-18T17:35:00+01:00", source: "test", delay: "clôture" });
const quotes = Object.fromEntries(Object.entries(PRICES).map(([isin, p]) => [isin, q(p)]));

/** Le plan validé par Julien, tel que livré dans les paramètres par défaut. */
const STRATEGY = DEFAULT_PARAMS.find((p) => p.key === "plan.settings")!.value as PlanSettings;
const strategy = (plan: Partial<PlanSettings> = {}) => storeWith({ fees: { legalCapBp: 50 }, plan: { ...STRATEGY, ...plan } });

function execute(date: string, suggested: SuggestedOrder[]): { orders: ExecutedOrder[]; cash: CashMovement[] } {
  const orders = suggested.map((s, i) => ({ id: `${date}-${i}`, date, isin: s.isin, side: "buy" as const, qty: s.qty, priceE4: s.limitPriceE4, feeCents: s.feeCents }));
  return { orders, cash: orders.map(cashMovementForOrder) };
}

describe("mode « cibles » : la stratégie validée", () => {
  it("les paramètres par défaut suivent la stratégie : WPEA à 120 €, PAEEM à 10 %, six actions à 5 %", () => {
    expect(STRATEGY.coreIsin).toBe(WPEA);
    expect(STRATEGY.coreTargetCents).toBe(12_000);
    expect(STRATEGY.selectionMode).toBe("targets");
    expect(STRATEGY.secondOrderFallback).toBe("core");
    expect(STRATEGY.secondOrderTargetsBp).toEqual({ [PAEEM]: 1_000, [DSY]: 500, [TTE]: 500, [SAN]: 500, [DG]: 500, [STM]: 500, [SU]: 500 });
    for (const isin of Object.keys(STRATEGY.secondOrderTargetsBp ?? {})) expect(byIsin.get(isin)?.pea.eligible).toBe(true);
  });

  it("décembre 2026 : 16 WPEA, puis 2 PAEEM ; aucune action ne tient encore sous 8 %", () => {
    const sheet = buildMonthlySheet({ date: "2026-12-21", params: strategy(), instruments, orders: [], cash: [], quotes });
    expect(sheet.etf.order).toMatchObject({ isin: WPEA, qty: 16, totalCents: 11_491 });
    expect(sheet.secondEtf).toMatchObject({ role: "secondary", order: { isin: PAEEM, qty: 2, totalCents: 6_866 } });
    expect(sheet.stock.kind).toBe("wait");
    expect(sheet.kittyAfterCents).toBe(20_000 - 11_491 - 6_866);
    expect(suggestedOrders(sheet).map((o) => o.ticker)).toEqual(["WPEA", "PAEEM"]);
  });

  it("janvier 2027 : Dassault Systèmes, seule action du plan sous 8 % d'un PEA de 400 €", () => {
    const dec = buildMonthlySheet({ date: "2026-12-21", params: strategy(), instruments, orders: [], cash: [], quotes });
    const done = execute("2026-12-21", suggestedOrders(dec));
    const cash: CashMovement[] = [{ date: "2026-12-19", kind: "contribution", amountCents: 20_000 }, ...done.cash];
    const jan = buildMonthlySheet({ date: "2027-01-20", params: strategy(), instruments, orders: done.orders, cash, quotes });
    expect(jan.stock.kind).toBe("buy");
    if (jan.stock.kind === "buy") expect(jan.stock.order).toMatchObject({ isin: DSY, qty: 1 });
    expect(jan.secondEtf).toBeNull();
  });

  it("classe les lignes par retard sur leur cible, l'ordre de la liste départage les égalités, l'ETF cœur est exclu", () => {
    const orders: ExecutedOrder[] = [
      { id: "1", date: "2027-01-20", isin: WPEA, side: "buy", qty: 100, priceE4: 71_100, feeCents: 0 },
      { id: "2", date: "2027-01-20", isin: PAEEM, side: "buy", qty: 2, priceE4: 339_900, feeCents: 0 },
      { id: "3", date: "2027-01-20", isin: DSY, side: "buy", qty: 4, priceE4: 230_000, feeCents: 0 },
    ];
    const snap = valuePortfolio(computePositions(orders), byIsin, new Map(Object.entries(PRICES)), 0);
    const plan = { ...STRATEGY, secondOrderTargetsBp: { ...STRATEGY.secondOrderTargetsBp, [WPEA]: 6_000 } };
    const ranking = rankTargets(plan, snap, byIsin);
    // DSY (≈ 10,6 %) a dépassé sa cible ; PAEEM (≈ 7,8 %) a moins de retard que les actions absentes.
    expect(ranking.map((t) => t.isin)).toEqual([TTE, SAN, DG, STM, SU, PAEEM]);
    expect(ranking.at(-1)).toMatchObject({ kind: "etf", targetBp: 1_000 });
  });

  it("aucune ligne ne passe : complément sur l'ETF cœur, ou rien si le repli est désactivé", () => {
    const only = { secondOrderTargetsBp: { [SU]: 500 } };
    const topup = buildMonthlySheet({ date: "2027-01-20", params: strategy({ ...only, secondOrderFallback: "core" }), instruments, orders: [], cash: [], quotes });
    expect(topup.stock.kind).toBe("wait");
    expect(topup.secondEtf?.role).toBe("core_topup");
    expect(topup.secondEtf?.order.isin).toBe(WPEA);
    expect(topup.kittyAfterCents).toBeGreaterThanOrEqual(0);
    expect(topup.kittyAfterCents).toBeLessThan(800); // moins d'une part de WPEA et ses frais

    const none = buildMonthlySheet({ date: "2027-01-20", params: strategy({ ...only, secondOrderFallback: "none" }), instruments, orders: [], cash: [], quotes });
    expect(none.secondEtf).toBeNull();
    expect(none.kittyAfterCents).toBe(20_000 - (none.etf.order?.totalCents ?? 0));
  });

  describe("épargne pour une action que seul le montant bloque", () => {
    // PEA de 2 844 € en WPEA : Schneider (≈ 233 €) tient sous 8 %, mais la cagnotte n'a qu'environ 105 €.
    const big: ExecutedOrder = { id: "w", date: "2026-11-25", isin: WPEA, side: "buy", qty: 400, priceE4: 71_100, feeCents: 0 };
    const cash: CashMovement[] = [{ date: "2026-11-24", kind: "contribution", amountCents: 284_400 + 2_000 }, cashMovementForOrder(big)];
    const params = strategy({ secondOrderTargetsBp: { [SU]: 500 } });

    it("garde la cagnotte et annonce l'achat dans 2 mois", () => {
      const sheet = buildMonthlySheet({ date: "2026-12-21", params, instruments, orders: [big], cash, quotes });
      expect(sheet.stock).toMatchObject({ kind: "wait", candidateIsin: SU, monthsUntilPossible: 2 });
      if (sheet.stock.kind === "wait") expect(sheet.stock.reason).toContain("épargne");
      // En 2026, l'exonération est hors d'atteinte : pas d'ordre de maintien.
      expect(sheet.secondEtf).toBeNull();
    });

    it("passe une seule part de WPEA quand sauter le second ordre ferait perdre l'exonération d'abonnement", () => {
      const sheet = buildMonthlySheet({ date: "2027-01-20", params, instruments, orders: [big], cash, quotes });
      expect(sheet.stock).toMatchObject({ kind: "wait", candidateIsin: SU });
      expect(sheet.secondEtf).toMatchObject({ role: "keepalive", order: { isin: WPEA, qty: 1 } });
      expect(sheet.kittyAfterCents).toBeGreaterThan(9_000); // l'épargne n'est presque pas entamée
    });
  });

  it("la fiche rendue présente l'ETF secondaire comme ordre n°2", () => {
    const sheet = buildMonthlySheet({ date: "2026-12-21", params: strategy(), instruments, orders: [], cash: [], quotes });
    const r = renderSheet(sheet, { instruments: byIsin, marketContext: [], upcoming: [] });
    expect(r.subject).toBe("Fiche d'ordre du 21 décembre 2026 — 16 WPEA + 2 PAEEM");
    expect(r.sections.map((s) => s.title)).toContain("Ordre n°2 — ETF secondaire");
    expect(r.text).toContain("la ligne la plus en retard sur sa cible");
  });

  it("le rapprochement regroupe deux ordres conseillés sur le même ETF", () => {
    const base = { limitPriceE4: 71_460, amountCents: 0, feeCents: 0, feeBp: 0, feeCappedByLaw: false, quote: q(71_100) };
    const s1: SuggestedOrder = { ...base, isin: WPEA, ticker: "WPEA", name: "WPEA", qty: 16, totalCents: 11_491 };
    const s2: SuggestedOrder = { ...base, isin: WPEA, ticker: "WPEA", name: "WPEA", qty: 11, totalCents: 7_900 };
    const executed: ExecutedOrder[] = [{ id: "1", date: "2027-01-20", isin: WPEA, side: "buy", qty: 27, priceE4: 71_200, feeCents: 97 }];
    const rec = reconcile([s1, s2], executed);
    expect(rec).toHaveLength(1);
    expect(rec[0]).toMatchObject({ suggestedQty: 27, executedQty: 27, suggestedTotalCents: 19_391 });
  });
});
