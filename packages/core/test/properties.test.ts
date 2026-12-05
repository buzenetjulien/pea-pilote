import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { brokerageFee, buildMonthlySheet, cashBalance, cashMovementForOrder, computePositions, lineAmount, maxAffordable, suggestedOrders, type CashMovement, type ExecutedOrder } from "../src";
import { DEFAULT_PARAMS, rankTargets, type PlanSettings } from "../src";
import { ACA, DCAM, DSY, instruments, intégral, PAEEM, storeWith, SU, TTE, WPEA } from "./fixtures";

describe("propriétés", () => {
  it("maxAffordable ne dépasse jamais le budget et achète des parts entières", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 1_000_000 }), fc.integer({ min: 100, max: 20_000_000 }), fc.boolean(), (budget, price, cap) => {
        const sched = { ...intégral, legalCapBp: cap ? 50 : null };
        const o = maxAffordable(budget, price, sched);
        if (o === null) {
          // même une action est hors budget
          const one = lineAmount(1, price);
          return one + brokerageFee(Math.max(one, 1), sched).fee > budget || budget <= 0;
        }
        return Number.isInteger(o.qty) && o.qty >= 1 && o.totalCents <= budget && o.amountCents + o.fee.fee === o.totalCents;
      }),
    );
  });

  it("simulation sur 36 mois : espèces jamais négatives, règles respectées, montants conservés", () => {
    fc.assert(
      fc.property(
        fc.array(fc.tuple(fc.integer({ min: 30_000, max: 80_000 }), fc.integer({ min: 100_000, max: 250_000 }), fc.integer({ min: 300_000, max: 800_000 })), { minLength: 36, maxLength: 36 }),
        fc.boolean(),
        (pricePath, cap) => {
          const params = storeWith({ fees: { legalCapBp: cap ? 50 : null }, plan: { rotation: [ACA, TTE] } });
          const orders: ExecutedOrder[] = [];
          const cash: CashMovement[] = [];
          let contributed = 0;
          let spent = 0;
          for (let m = 0; m < 36; m += 1) {
            const y = 2027 + Math.floor(m / 12);
            const month = String((m % 12) + 1).padStart(2, "0");
            const date = `${y}-${month}-20`;
            const [etfP, acaP, tteP] = pricePath[m]!;
            const quotes = Object.fromEntries([[DCAM, etfP], [ACA, acaP], [TTE, tteP]].map(([i, p]) => [i, { priceE4: p as number, asOf: date, source: "test", delay: "c" }]));
            cash.push({ date: `${y}-${month}-02`, kind: "contribution", amountCents: 20_000 });
            contributed += 20_000;
            const sheet = buildMonthlySheet({ date, params, instruments, orders, cash, quotes });
            const suggested = suggestedOrders(sheet);
            expect(suggested.length).toBeLessThanOrEqual(2);
            for (const s of suggested) {
              expect(Number.isInteger(s.qty) && s.qty >= 1).toBe(true);
              // exécution au prix limite, le pire cas
              const exec: ExecutedOrder = { id: `${date}-${s.isin}`, date, isin: s.isin, side: "buy", qty: s.qty, priceE4: s.limitPriceE4, feeCents: s.feeCents };
              orders.push(exec);
              const mv = cashMovementForOrder(exec);
              cash.push(mv);
              spent += -mv.amountCents;
            }
            if (sheet.stock.kind === "buy") {
              const failed = sheet.stock.checks.filter((c) => !c.ok);
              expect(failed).toEqual([]);
            }
            const balance = cashBalance(cash);
            expect(balance).toBeGreaterThanOrEqual(0);
            expect(balance).toBe(contributed - spent);
            expect(sheet.kittyAfterCents).toBe(balance);
          }
          const positions = computePositions(orders);
          for (const p of positions.values()) expect(Number.isInteger(p.qty)).toBe(true);
          return true;
        },
      ),
      { numRuns: 60 },
    );
  });

  it("mode « cibles » sur 36 mois : au plus 2 ordres, espèces positives, achats d'actions conformes, ETF limités au cœur et aux cibles", () => {
    const strategy = DEFAULT_PARAMS.find((p) => p.key === "plan.settings")!.value as PlanSettings;
    const targets = { [PAEEM]: 1_000, [DSY]: 500, [TTE]: 500, [SU]: 500 };
    fc.assert(
      fc.property(
        fc.array(
          fc.tuple(fc.integer({ min: 50_000, max: 100_000 }), fc.integer({ min: 250_000, max: 450_000 }), fc.integer({ min: 150_000, max: 400_000 }), fc.integer({ min: 500_000, max: 1_100_000 }), fc.integer({ min: 1_500_000, max: 3_000_000 })),
          { minLength: 36, maxLength: 36 },
        ),
        fc.boolean(),
        fc.constantFrom<"core" | "none">("core", "none"),
        (pricePath, cap, fallback) => {
          const params = storeWith({
            fees: { legalCapBp: cap ? 50 : null },
            plan: { ...strategy, rotation: [DSY, TTE, SU], secondOrderTargetsBp: targets, secondOrderFallback: fallback },
          });
          const orders: ExecutedOrder[] = [];
          const cash: CashMovement[] = [];
          for (let m = 0; m < 36; m += 1) {
            const y = 2027 + Math.floor(m / 12);
            const month = String((m % 12) + 1).padStart(2, "0");
            const date = `${y}-${month}-20`;
            const [w, e, d, t, su] = pricePath[m]!;
            const quotes = Object.fromEntries([[WPEA, w], [PAEEM, e], [DSY, d], [TTE, t], [SU, su]].map(([i, p]) => [i, { priceE4: p as number, asOf: date, source: "test", delay: "c" }]));
            cash.push({ date: `${y}-${month}-02`, kind: "contribution", amountCents: 20_000 });
            const sheet = buildMonthlySheet({ date, params, instruments, orders, cash, quotes });
            const suggested = suggestedOrders(sheet);
            expect(suggested.length).toBeLessThanOrEqual(2);
            expect(sheet.stock.kind === "buy" && sheet.secondEtf !== null).toBe(false);
            for (const s of suggested) {
              expect(Number.isInteger(s.qty) && s.qty >= 1).toBe(true);
              if (s !== sheet.etf.order && sheet.stock.kind !== "buy") expect([WPEA, PAEEM]).toContain(s.isin);
              const exec: ExecutedOrder = { id: `${date}-${s.isin}-${s.qty}`, date, isin: s.isin, side: "buy", qty: s.qty, priceE4: s.limitPriceE4, feeCents: s.feeCents };
              orders.push(exec);
              cash.push(cashMovementForOrder(exec));
            }
            if (sheet.stock.kind === "buy") expect(sheet.stock.checks.filter((c) => !c.ok)).toEqual([]);
            expect(cashBalance(cash)).toBeGreaterThanOrEqual(0);
            expect(sheet.kittyAfterCents).toBe(cashBalance(cash));
            // Le classement ne propose jamais l'ETF cœur ni une ligne au-dessus de sa cible.
            for (const g of rankTargets(params.get("plan.settings", date), sheet.portfolioAfter, new Map(instruments.map((i) => [i.isin, i])))) {
              expect(g.isin).not.toBe(WPEA);
              expect(g.gapBp).toBeGreaterThan(0);
            }
          }
          return true;
        },
      ),
      { numRuns: 40 },
    );
  });
});
