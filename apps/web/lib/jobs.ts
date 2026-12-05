/**
 * Tâches planifiées, déclenchées par Supabase Cron via /api/cron/[job].
 *
 * - quotes : clôtures des titres suivis, en respectant le quota gratuit du fournisseur.
 * - fx : EUR/USD de référence de la BCE.
 * - alerts : variations quotidiennes et concentration.
 * - sheet : fiche d'ordre le jour d'investissement (ou le premier jour de bourse qui suit).
 */
import {
  buildMonthlySheet,
  computePositions,
  concentrationAlerts,
  formatBp,
  formatPrice,
  isTradingDay,
  renderSheet,
  sheetDateForMonth,
  shareBp,
  valuePortfolio,
  cashBalance,
  type MonthlySheet,
} from "@pea/core";
import { EodhdProvider, eodhdSymbol, fetchEcbEurUsd, parisParts } from "@pea/data";
import { db } from "./db";
import { big, fromIsoDate, num, toIsoDate } from "./convert";
import { env } from "./env";
import { notify } from "./notify";
import { lastTwoQuotes, latestQuotes, loadCash, loadInstruments, loadOrders, loadParams } from "./repo";

export type JobName = "quotes" | "fx" | "alerts" | "sheet";

async function track<T>(job: JobName, fn: (run: { calls: number }) => Promise<T>): Promise<T> {
  const run = await db.jobRun.create({ data: { job } });
  const counter = { calls: 0 };
  try {
    const out = await fn(counter);
    await db.jobRun.update({ where: { id: run.id }, data: { finishedAt: new Date(), ok: true, detail: JSON.stringify(out).slice(0, 2000), apiCalls: counter.calls } });
    return out;
  } catch (e) {
    await db.jobRun.update({ where: { id: run.id }, data: { finishedAt: new Date(), ok: false, detail: (e as Error).message, apiCalls: counter.calls } });
    throw e;
  }
}

/** Appels déjà consommés aujourd'hui (heure de Paris) chez le fournisseur de cours. */
async function callsUsedToday(now: Date): Promise<number> {
  const today = parisParts(now).date;
  const since = new Date(`${today}T00:00:00+01:00`);
  const agg = await db.jobRun.aggregate({ where: { job: "quotes", startedAt: { gte: since } }, _sum: { apiCalls: true } });
  return agg._sum.apiCalls ?? 0;
}

/** Ordre de priorité : ETF cœur, lignes détenues, lignes cibles du second ordre, liste d'actions, puis le reste. */
async function trackedIsins(): Promise<string[]> {
  const [params, instruments, orders] = await Promise.all([loadParams(), loadInstruments(), loadOrders()]);
  const today = toIsoDate(new Date());
  const plan = params.get("plan.settings", today);
  const held = [...computePositions(orders).values()].filter((p) => p.qty > 0).map((p) => p.isin);
  const targets = Object.keys(plan.secondOrderTargetsBp ?? {});
  let bonusCandidates: string[] = [];
  try {
    bonusCandidates = params.get("bonus.settings", today).candidates;
  } catch {
    /* paramètre absent d'une base ancienne : lancer les graines */
  }
  const ordered = [plan.coreIsin, ...held, ...targets, ...plan.rotation, ...bonusCandidates, ...instruments.map((i) => i.isin)];
  return [...new Set(ordered)];
}

export async function runQuotes(now = new Date()): Promise<{ fetched: number; skipped: string[] }> {
  return track("quotes", async (run) => {
    const params = await loadParams();
    const today = parisParts(now).date;
    const data = params.get("data.settings", today);
    const hours = params.get("market.hours", today);
    if (!isTradingDay(today, hours)) return { fetched: 0, skipped: ["jour sans bourse"] };
    const budget = data.quotesDailyCallLimit - (await callsUsedToday(now));
    const instruments = new Map((await db.instrument.findMany({ where: { active: true } })).map((i) => [i.isin, i]));
    const isins = (await trackedIsins()).filter((i) => instruments.has(i));
    const skipped: string[] = [];
    const symbols: { isin: string; symbol: string }[] = [];
    for (const isin of isins) {
      const inst = instruments.get(isin)!;
      try {
        symbols.push({ isin, symbol: inst.providerSymbol ?? eodhdSymbol(inst.ticker, inst.mic) });
      } catch (e) {
        skipped.push(`${inst.name} : ${(e as Error).message}`);
      }
    }
    const allowed = symbols.slice(0, Math.max(budget, 0));
    for (const s of symbols.slice(allowed.length)) skipped.push(`${s.symbol} : quota quotidien atteint`);
    if (allowed.length === 0) return { fetched: 0, skipped };
    const provider = new EodhdProvider(env().EODHD_API_KEY);
    run.calls = allowed.length;
    const quotes = await provider.latest(allowed.map((s) => s.symbol));
    let fetched = 0;
    for (const { isin, symbol } of allowed) {
      const q = quotes.get(symbol);
      if (!q) {
        skipped.push(`${symbol} : pas de cours renvoyé`);
        continue;
      }
      await db.quote.upsert({
        where: { isin_asOf_source: { isin, asOf: new Date(q.asOf), source: q.source } },
        create: { isin, priceE4: big(q.priceE4), asOf: new Date(q.asOf), delay: q.delay, source: q.source },
        update: {},
      });
      fetched += 1;
    }
    return { fetched, skipped };
  });
}

export async function runFx(): Promise<{ rate: string | null }> {
  return track("fx", async () => {
    const fx = await fetchEcbEurUsd();
    if (!fx) return { rate: null };
    await db.marketPoint.upsert({
      where: { series_date_source: { series: "EURUSD", date: fromIsoDate(fx.date), source: fx.source } },
      create: { series: "EURUSD", date: fromIsoDate(fx.date), valueE4: big(fx.rateE4), source: fx.source },
      update: {},
    });
    return { rate: `${fx.rateE4} au ${fx.date}` };
  });
}

export async function runAlerts(now = new Date()): Promise<{ created: number }> {
  return track("alerts", async () => {
    const today = parisParts(now).date;
    const [params, instruments, orders, cash, quotes] = await Promise.all([loadParams(), loadInstruments(), loadOrders(), loadCash(), latestQuotes()]);
    const data = params.get("data.settings", today);
    const rules = params.get("rules.portfolio", today);
    const byIsin = new Map(instruments.map((i) => [i.isin, i]));
    const positions = computePositions(orders);
    const held = [...positions.values()].filter((p) => p.qty > 0).map((p) => p.isin);
    let created = 0;
    const since = fromIsoDate(today);
    const exists = async (kind: string, isin: string | null) =>
      (await db.alert.count({ where: { kind, isin, createdAt: { gte: since } } })) > 0;

    // Variation de plus de X % en une séance sur une ligne détenue
    const lastTwo = await lastTwoQuotes(held);
    for (const [isin, qs] of lastTwo) {
      const [last, prev] = qs;
      if (!last || !prev || prev.priceE4 === 0) continue;
      const move = shareBp(last.priceE4 - prev.priceE4, prev.priceE4);
      if (Math.abs(move) > data.dailyMoveAlertBp && !(await exists("daily_move", isin))) {
        await db.alert.create({
          data: {
            kind: "daily_move",
            level: "warning",
            isin,
            message: `${byIsin.get(isin)?.name ?? isin} : ${move > 0 ? "+" : ""}${formatBp(move)} en une séance (${formatPrice(prev.priceE4)} → ${formatPrice(last.priceE4)}, ${last.source}). Pas de réaction impulsive : la discipline mensuelle prime.`,
          },
        });
        created += 1;
      }
    }

    // Éligibilité PEA perdue sur une ligne détenue
    for (const isin of held) {
      const inst = byIsin.get(isin);
      if (inst && !inst.pea.eligible && !(await exists("pea_eligibility", isin))) {
        await db.alert.create({ data: { kind: "pea_eligibility", level: "warning", isin, message: `${inst.name} n'est plus marqué éligible au PEA (${inst.pea.source}, ${inst.pea.checkedAt}).` } });
        created += 1;
      }
    }

    // Concentration
    const prices = new Map(Object.entries(quotes).map(([k, q]) => [k, q.priceE4]));
    if (held.every((i) => prices.has(i)) && held.length > 0) {
      const snap = valuePortfolio(positions, byIsin, prices, cashBalance(cash));
      for (const a of concentrationAlerts(snap, rules, byIsin)) {
        if (a.level === "warning" && !(await exists("concentration", null))) {
          await db.alert.create({ data: { kind: "concentration", level: a.level, message: a.message } });
          created += 1;
        }
      }
    }
    return { created };
  });
}

/** Lignes de contexte de marché à partir des données disponibles, chacune datée et sourcée. */
async function marketContext(sheet: MonthlySheet, coreIsin: string): Promise<string[]> {
  const lines: string[] = [];
  const fx = await db.marketPoint.findMany({ where: { series: "EURUSD" }, orderBy: { date: "desc" }, take: 40 });
  const lastFx = fx[0];
  if (lastFx) {
    const monthAgo = fx.find((p) => p.date.getTime() <= lastFx.date.getTime() - 28 * 86_400_000);
    const rate = (num(lastFx.valueE4) / 10_000).toFixed(4).replace(".", ",");
    let line = `EUR/USD ${rate} (${lastFx.source}, ${toIsoDate(lastFx.date)})`;
    if (monthAgo) {
      const ch = shareBp(num(lastFx.valueE4) - num(monthAgo.valueE4), num(monthAgo.valueE4));
      line += `, ${ch >= 0 ? "+" : ""}${formatBp(ch)} sur un mois : ${ch > 0 ? "un euro plus fort réduit la valeur en euros de la partie américaine de l'ETF Monde" : "un dollar plus fort augmente la valeur en euros de la partie américaine de l'ETF Monde"}.`;
    } else line += ".";
    lines.push(line);
  } else {
    lines.push("EUR/USD : pas encore de donnée BCE en base.");
  }
  const coreQuotes = await db.quote.findMany({ where: { isin: coreIsin }, orderBy: { asOf: "desc" }, take: 30 });
  const last = coreQuotes[0];
  const old = coreQuotes.find((q) => last && q.asOf.getTime() <= last.asOf.getTime() - 28 * 86_400_000);
  if (last && old) {
    const ch = shareBp(num(last.priceE4) - num(old.priceE4), num(old.priceE4));
    lines.push(`ETF Monde (cœur) : ${ch >= 0 ? "+" : ""}${formatBp(ch)} sur un mois (${last.source}, ${toIsoDate(last.asOf)}).`);
  }
  lines.push("Valorisation du marché (PER du MSCI World et du Stoxx 600) : non disponible avant la phase 2.");
  void sheet;
  return lines;
}

export async function generateSheet(date: string, opts: { send: boolean; force?: boolean }) {
  const existing = await db.monthlySheet.findUnique({ where: { date: fromIsoDate(date) } });
  if (existing && !opts.force) return { id: existing.id, created: false, subject: existing.subject };
  const [params, instruments, orders, cash, quotes] = await Promise.all([
    loadParams(), loadInstruments(), loadOrders(), loadCash(), latestQuotes(new Date(`${date}T23:59:59Z`)),
  ]);
  const sheet = buildMonthlySheet({ date, params, instruments, orders, cash, quotes });
  const plan = params.get("plan.settings", date);
  const rendered = renderSheet(sheet, {
    instruments: new Map(instruments.map((i) => [i.isin, i])),
    marketContext: await marketContext(sheet, plan.coreIsin),
    upcoming: ["Calendrier des résultats et des dividendes : disponible en phase 2."],
  });
  const data = { payload: sheet as unknown as object, subject: rendered.subject, text: rendered.text, html: rendered.html };
  const row = existing
    ? await db.monthlySheet.update({ where: { id: existing.id }, data })
    : await db.monthlySheet.create({ data: { date: fromIsoDate(date), ...data } });
  let notified = null;
  if (opts.send) {
    notified = await notify(rendered.subject, rendered.text, rendered.html, `${env().APP_URL}/fiche/${date}`);
    await db.monthlySheet.update({
      where: { id: row.id },
      data: { emailedAt: notified.email === "sent" ? new Date() : null, pushedAt: notified.push.sent > 0 ? new Date() : null },
    });
  }
  return { id: row.id, created: true, subject: rendered.subject, notified };
}

/** Appelée chaque matin : génère et envoie la fiche si c'est le jour d'investissement du mois. */
export async function runSheet(now = new Date()) {
  return track("sheet", async () => {
    const params = await loadParams();
    const { date: today } = parisParts(now);
    const plan = params.get("plan.settings", today);
    const hours = params.get("market.hours", today);
    const [y, m] = today.split("-").map(Number) as [number, number];
    const due = sheetDateForMonth(y, m, plan.investDayOfMonth, hours);
    if (today !== due) return { due, generated: false };
    const out = await generateSheet(today, { send: true });
    return { due, generated: out.created, subject: out.subject };
  });
}
