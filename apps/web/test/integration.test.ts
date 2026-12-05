/**
 * Test d'intégration sur une vraie base PostgreSQL (ignoré sans DATABASE_URL).
 * Saisie d'un versement et d'un ordre, puis calcul de la fiche du mois.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { generateSheet } from "@/lib/jobs";
import { InputError, recordCash, recordOrder, addParamVersion, loadParams, recordBonus, deleteBonus, loadCash, loadOrders, loadInstruments, latestQuotes } from "@/lib/repo";
import { bonusEnvelope, buildMonthlySheet, DEFAULT_INSTRUMENTS, DEFAULT_PARAMS, type MonthlySheet } from "@pea/core";

const run = process.env.DATABASE_URL ? describe : describe.skip;
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

run("intégration base de données", () => {
  beforeAll(async () => {
    await db.$executeRawUnsafe('TRUNCATE "CashMovement", "Order", "Quote", "MonthlySheet", "Parameter", "Instrument", "Alert", "JobRun", "AuditLog", "MarketPoint" CASCADE');
    for (const p of DEFAULT_PARAMS) {
      await db.parameter.create({ data: { key: p.key, value: p.value as object, validFrom: d(p.validFrom), validTo: null, source: p.source, confirmed: p.confirmed } });
    }
    for (const i of DEFAULT_INSTRUMENTS) {
      await db.instrument.create({
        data: { isin: i.isin, ticker: i.ticker, name: i.name, kind: i.kind, mic: i.mic, sector: i.sector, country: i.country, tickE4: i.tickE4, peaEligible: i.pea.eligible, peaSource: i.pea.source, peaCheckedAt: d(i.pea.checkedAt) },
      });
    }
    // Cours fictifs pour le test
    // WPEA (ETF cœur), PAEEM (émergents), Dassault Systèmes, TotalEnergies
    for (const [isin, p] of [["IE0002XZSHO1", 71_100n], ["FR0013412020", 339_900n], ["FR0014003TT8", 230_000n], ["FR0000120271", 810_000n], ["NL0010273215", 12_800_000n]] as const) {
      await db.quote.create({ data: { isin, priceE4: p, asOf: new Date("2027-01-19T16:35:00Z"), delay: "clôture", source: "test" } });
    }
  });
  afterAll(async () => db.$disconnect());

  it("refuse un ordre fractionnaire ou non éligible", async () => {
    await expect(recordOrder({ date: "2026-12-21", isin: "IE0002XZSHO1", side: "buy", qty: 1.5, priceE4: 71_100, feeCents: 99 })).rejects.toThrow(InputError);
    await db.instrument.update({ where: { isin: "FR0000120271" }, data: { peaEligible: false } });
    await expect(recordOrder({ date: "2026-12-21", isin: "FR0000120271", side: "buy", qty: 1, priceE4: 550_000, feeCents: 99 })).rejects.toThrow(/éligible/);
    await db.instrument.update({ where: { isin: "FR0000120271" }, data: { peaEligible: true } });
  });

  it("enregistre un versement et un ordre, puis calcule la fiche de janvier", async () => {
    await recordCash("2026-12-18", "contribution", 20_000, "Versement décembre");
    await recordOrder({ date: "2026-12-21", isin: "IE0002XZSHO1", side: "buy", qty: 16, priceE4: 71_400, feeCents: 57 });
    const cash = await db.cashMovement.findMany();
    expect(cash.reduce((s, c) => s + c.amountCents, 0n)).toBe(20_000n - 11_424n - 57n);

    const out = await generateSheet("2027-01-20", { send: false });
    expect(out.created).toBe(true);
    const row = await db.monthlySheet.findUniqueOrThrow({ where: { id: out.id } });
    const sheet = row.payload as unknown as MonthlySheet;
    expect(sheet.etf.order).toMatchObject({ isin: "IE0002XZSHO1", qty: 16 });
    // Pas encore d'émergents : PAEEM est la ligne la plus en retard sur sa cible de 10 %.
    expect(sheet.secondEtf).toMatchObject({ role: "secondary", order: { isin: "FR0013412020" } });
    expect(sheet.plannedContributionAddedCents).toBe(20_000);
    expect(row.text).toContain("ORDRE N°2 — ETF SECONDAIRE");
    expect(row.text).toContain("pas un conseil en investissement personnalisé");
  });

  it("versionne un paramètre sans toucher aux fiches passées", async () => {
    const before = (await loadParams()).get("plan.settings", "2027-01-20");
    await addParamVersion({ key: "plan.settings", value: { ...before, coreTargetCents: 15_000 }, validFrom: "2027-02-01", source: "test", confirmed: true });
    const store = await loadParams();
    expect(store.get("plan.settings", "2027-01-20").coreTargetCents).toBe(12_000);
    expect(store.get("plan.settings", "2027-02-22").coreTargetCents).toBe(15_000);
  });

  it("une prime reste dans sa poche : la fiche mensuelle ne change pas", async () => {
    const [params, instruments] = await Promise.all([loadParams(), loadInstruments()]);
    const quotes = await latestQuotes();
    const sheetAt = async () => buildMonthlySheet({ date: "2027-01-20", params, instruments, orders: await loadOrders(), cash: await loadCash(), quotes });
    const before = await sheetAt();

    const id = await recordBonus("2027-01-15", 250_000, "Prime de janvier");
    await expect(recordCash("2027-01-15", "bonus", 250_000)).rejects.toThrow(InputError);
    const env = bonusEnvelope({ date: "2027-01-16", bonusId: id, params, instruments, orders: await loadOrders(), cash: await loadCash(), quotes });
    expect(env.availableCents).toBe(250_000);
    expect(env.candidates.find((c) => c.isin === "NL0010273215")?.maxQty).toBe(1);

    await recordOrder({ date: "2027-01-16", isin: "NL0010273215", side: "buy", qty: 1, priceE4: 12_810_000, feeCents: 115, bonusId: id });
    const after = await sheetAt();
    expect(after.etf).toEqual(before.etf);
    expect(after.secondEtf).toEqual(before.secondEtf);
    expect(after.kittyAfterCents).toBe(before.kittyAfterCents);
    expect(after.bonusPocket.lines.map((l) => l.isin)).toEqual(["NL0010273215"]);
    await expect(deleteBonus(id)).rejects.toThrow(/ordres sont rattachés/);
  });
});
