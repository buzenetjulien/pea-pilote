import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  bonusDossier,
  bonusEnvelope,
  BonusError,
  buildMonthlySheet,
  cashMovementForOrder,
  checkBonusPlan,
  DEFAULT_PARAMS,
  formatEur,
  parseBonusAnswer,
  reservedBonusCents,
  type CashMovement,
  type ExecutedOrder,
  type PlanSettings,
  type Quote,
} from "../src";
import { DSY, instruments, PAEEM, SAN, STM, storeWith, SU, TTE, WPEA } from "./fixtures";

const ASML = "NL0010273215";
const ARGX = "NL0010832176";
const BESI = "NL0012866412";

// Cours fictifs proches du 4 décembre 2026, uniquement pour les tests.
const PRICES: Record<string, number> = {
  [WPEA]: 71_100, [PAEEM]: 339_900, [DSY]: 230_000, [TTE]: 810_000, [SAN]: 1_000_000, [STM]: 400_000, [SU]: 2_310_000,
  [ASML]: 12_800_000, [ARGX]: 7_900_000,
};
const q = (priceE4: number): Quote => ({ priceE4, asOf: "2027-04-17T17:35:00+02:00", source: "test", delay: "clôture" });
const quotes = Object.fromEntries(Object.entries(PRICES).map(([isin, p]) => [isin, q(p)]));
const STRATEGY = DEFAULT_PARAMS.find((p) => p.key === "plan.settings")!.value as PlanSettings;
const params = storeWith({ fees: { legalCapBp: 50 }, plan: STRATEGY });

const bonusIn = (amount: number, date = "2027-04-15"): CashMovement => ({ date, kind: "bonus", amountCents: amount, label: "Prime" });
function buy(id: string, date: string, isin: string, qty: number, bonusId?: string): ExecutedOrder {
  return { id, date, isin, side: "buy", qty, priceE4: PRICES[isin]!, feeCents: 99, bonusId };
}

describe("primes : poche séparée", () => {
  it("la part non investie d'une prime = primes reçues − coût des ordres de prime", () => {
    const o = buy("b1", "2027-04-16", SU, 4, "prime-1");
    const cash = [bonusIn(300_000), cashMovementForOrder(o)];
    expect(reservedBonusCents(cash, [o], "2027-04-16")).toBe(300_000 - 92_400 - 99);
    expect(reservedBonusCents(cash, [o], "2027-04-14")).toBe(0);
  });

  it("la fiche mensuelle ignore la prime, ses ordres et ses espèces", () => {
    const monthly = [buy("m1", "2027-03-22", WPEA, 16)];
    const baseCash: CashMovement[] = [{ date: "2027-03-02", kind: "contribution", amountCents: 20_000 }, ...monthly.map(cashMovementForOrder)];
    const without = buildMonthlySheet({ date: "2027-04-20", params, instruments, orders: monthly, cash: baseCash, quotes });

    const bonusOrders = [buy("b1", "2027-04-16", ASML, 1, "prime-1"), buy("b2", "2027-04-16", ARGX, 2, "prime-1")];
    const cash = [...baseCash, bonusIn(300_000), ...bonusOrders.map(cashMovementForOrder)];
    const withBonus = buildMonthlySheet({ date: "2027-04-20", params, instruments, orders: [...monthly, ...bonusOrders], cash, quotes });

    expect(withBonus.etf).toEqual(without.etf);
    expect(withBonus.secondEtf).toEqual(without.secondEtf);
    expect(withBonus.stock.kind).toBe(without.stock.kind);
    expect(withBonus.kittyAfterCents).toBe(without.kittyAfterCents);
    expect(withBonus.portfolioAfter).toEqual(without.portfolioAfter);
    expect(withBonus.totalContributionsCents).toBe(without.totalContributionsCents);
    // Les deux ordres de prime du mois ne prennent pas la place des ordres mensuels…
    expect(suggestedCount(withBonus)).toBe(2);
    // … mais comptent pour l'exonération d'abonnement, comme chez la banque.
    expect(withBonus.subscription.ordersSoFar).toBe(without.subscription.ordersSoFar + 2);
    expect(withBonus.bonusPocket.lines.map((l) => l.isin).sort()).toEqual([ARGX, ASML].sort());
    expect(withBonus.bonusPocket.cashCents).toBe(300_000 - 128_000 - 158_000 - 198);
  });
});

function suggestedCount(s: ReturnType<typeof buildMonthlySheet>): number {
  return [s.etf.order, s.stock.kind === "buy" ? s.stock.order : null, s.secondEtf?.order ?? null].filter(Boolean).length;
}

describe("primes : enveloppe et vérification", () => {
  const cash = [bonusIn(300_000)];
  const env = bonusEnvelope({ date: "2027-04-17", bonusId: "prime-1", params, instruments, orders: [], cash, quotes });

  it("propose les titres candidats avec le coût d'une action et la quantité possible", () => {
    expect(env.availableCents).toBe(300_000);
    const asml = env.candidates.find((c) => c.isin === ASML)!;
    expect(asml.limitPriceE4).toBe(12_864_000);
    expect(asml.oneShareCostCents).toBe(128_640 + 116);
    expect(asml.maxQty).toBe(2);
    expect(env.candidates.find((c) => c.isin === ARGX)?.maxQty).toBe(3);
    // BESI n'a pas de cours dans ce test : écartée, avec la raison.
    expect(env.excluded).toContainEqual({ isin: BESI, name: "BE Semiconductor Industries", reason: "pas de cours récent" });
  });

  it("accepte un plan conforme et signale la concentration sans la bloquer", () => {
    const r = checkBonusPlan(env, [{ isin: ASML, qty: 1, why: "carnet de commandes" }, { isin: ARGX, qty: 1 }, { isin: SU, qty: 3 }], params, instruments);
    expect(r.errors).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.orders.map((o) => [o.ticker, o.qty])).toEqual([["ASML", 1], ["ARGX", 1], ["SU", 3]]);
    expect(r.totalCents + r.leftoverCents).toBe(300_000);
    expect(r.warnings.some((w) => w.includes("ASML Holding pèsera"))).toBe(true);
  });

  it("refuse fractions, dépassement du montant, trop d'ordres, petits ordres et titres hors liste", () => {
    expect(checkBonusPlan(env, [{ isin: ASML, qty: 1.5 }], params, instruments).errors[0]).toMatch(/entières/);
    expect(checkBonusPlan(env, [{ isin: ASML, qty: 3 }], params, instruments).errors[0]).toMatch(/disponibles/);
    expect(checkBonusPlan(env, [{ isin: DSY, qty: 1 }], params, instruments).errors[0]).toMatch(/minimum/);
    expect(checkBonusPlan(env, [{ isin: WPEA, qty: 50 }], params, instruments).errors[0]).toMatch(/titres proposés/);
    const six = [DSY, TTE, SAN, STM, SU, ARGX].map((isin) => ({ isin, qty: 1 }));
    expect(checkBonusPlan(env, six, params, instruments).errors).toContain("6 ordres pour 5 au maximum");
    expect(checkBonusPlan(env, [], params, instruments).ok).toBe(false);
  });

  it("ne valide jamais un plan qui coûte plus que la prime disponible", () => {
    const isins = env.candidates.map((c) => c.isin);
    fc.assert(
      fc.property(fc.array(fc.tuple(fc.constantFrom(...isins), fc.integer({ min: 1, max: 40 })), { minLength: 1, maxLength: 5 }), (picks) => {
        const r = checkBonusPlan(env, picks.map(([isin, qty]) => ({ isin, qty })), params, instruments);
        if (r.ok) expect(r.totalCents).toBeLessThanOrEqual(env.availableCents);
        else expect(r.errors.length).toBeGreaterThan(0);
        for (const o of r.orders) expect(Number.isInteger(o.qty)).toBe(true);
      }),
    );
  });

  it("prépare un dossier avec le montant, les contraintes, les titres et le format de réponse", () => {
    const d = bonusDossier(env, instruments);
    expect(d).toContain(`Montant disponible : ${formatEur(300_000)}`);
    expect(d).toContain("Au plus 5 titres différents");
    expect(d).toContain("ASML Holding (ASML, NL0010273215");
    expect(d).toContain('"bonusId": "prime-1"');
    expect(d).toContain("pas un conseil en investissement personnalisé");
  });

  it("lit le bloc JSON de la réponse collée", () => {
    const answer = "Analyse…\n```json\n{\"bonusId\": \"prime-1\", \"orders\": [{\"isin\": \"NL0010273215\", \"qty\": 1, \"why\": \"IA\"}], \"summary\": \"ok\"}\n```\nFin.";
    expect(parseBonusAnswer(answer)).toEqual({ bonusId: "prime-1", picks: [{ isin: ASML, qty: 1, why: "IA" }], summary: "ok" });
    expect(() => parseBonusAnswer("pas de JSON")).toThrow(BonusError);
    expect(() => parseBonusAnswer('```json\n{"orders": [{"isin": "XX", "qty": 1}]}\n```')).toThrow(/ISIN/);
  });
});
