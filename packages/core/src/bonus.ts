/**
 * Primes investies en actions.
 *
 * Choix de Julien (05/12/2026) : une prime va entièrement en actions, et les règles de construction
 * mensuelles (8 % par ligne, 30 % d'actions, secteurs, 2 ordres par mois, seuil de frais) ne s'appliquent pas
 * à ces achats. Restent contrôlés : éligibilité PEA, place autorisée, actions entières, montant disponible,
 * nombre d'ordres et montant minimum d'un ordre. Les dépassements des seuils habituels sont signalés, pas bloqués.
 *
 * Les primes forment une poche à part : la stratégie mensuelle ne voit ni elles ni leurs actions.
 * Les poids affichés ici portent sur le PEA entier, pour information.
 *
 * Le choix des titres selon l'actualité se fait hors de l'application (conception gratuite) : elle prépare
 * un dossier à coller dans Claude, puis vérifie la réponse avant d'en faire des ordres conseillés.
 */
import { costOf, limitPrice } from "./allocation";
import { formatBp, formatEur, formatPrice, lineAmount, shareBp, type Bp, type Cents, type PriceE4 } from "./money";
import type { BonusSettings, IsoDate, ParamStore } from "./params";
import {
  cashBalance,
  computePositions,
  valuePortfolio,
  type CashMovement,
  type ExecutedOrder,
  type Instrument,
  type PortfolioSnapshot,
} from "./portfolio";
import type { Quote, SuggestedOrder } from "./engine";

export class BonusError extends Error {}

/**
 * Part des primes pas encore investie : primes reçues moins le coût des ordres rattachés à une prime.
 * Cet argent est mis de côté pour les ordres de prime et n'entre pas dans la cagnotte mensuelle.
 */
export function reservedBonusCents(cash: CashMovement[], orders: ExecutedOrder[], asOf: IsoDate): Cents {
  const received = cash.filter((m) => m.kind === "bonus" && m.date <= asOf).reduce((s, m) => s + m.amountCents, 0);
  const spent = orders
    .filter((o) => o.bonusId && o.date <= asOf)
    .reduce((s, o) => s + (o.side === "buy" ? lineAmount(o.qty, o.priceE4) + o.feeCents : -(lineAmount(o.qty, o.priceE4) - o.feeCents)), 0);
  const reserved = Math.max(received - spent, 0);
  return Math.min(reserved, Math.max(cashBalance(cash, asOf), 0));
}

export interface BonusCandidate {
  isin: string;
  ticker: string;
  name: string;
  sector: string | null;
  quote: Quote;
  limitPriceE4: PriceE4;
  /** Coût d'une action au prix limite, frais compris. */
  oneShareCostCents: Cents;
  /** Actions entières achetables avec toute l'enveloppe. */
  maxQty: number;
  heldQty: number;
  /** Poids actuel dans le PEA (enveloppe comprise dans le total). */
  weightBp: Bp;
}

export interface BonusEnvelope {
  date: IsoDate;
  bonusId: string;
  /** Montant disponible pour la prime (part non investie). */
  availableCents: Cents;
  settings: BonusSettings;
  limitMarginBp: Bp;
  allowedMarkets: string[];
  /** PEA entier (poids donnés pour information). */
  snapshot: PortfolioSnapshot;
  /** Poche des primes seule : actions achetées avec les primes, et part non investie. */
  bonusPocket: PortfolioSnapshot;
  candidates: BonusCandidate[];
  /** Titres candidats écartés (pas de cours, non éligibles, place non autorisée, trop chers). */
  excluded: { isin: string; name: string; reason: string }[];
}

export interface BonusEnvelopeInput {
  date: IsoDate;
  bonusId: string;
  params: ParamStore;
  instruments: Instrument[];
  orders: ExecutedOrder[];
  cash: CashMovement[];
  quotes: Record<string, Quote>;
}

/** Ce que la prime permet d'acheter : montant disponible, titres candidats, coût d'une action, quantités possibles. */
export function bonusEnvelope(input: BonusEnvelopeInput): BonusEnvelope {
  const { date, params } = input;
  const settings = params.get("bonus.settings", date);
  const rules = params.get("rules.portfolio", date);
  const plan = params.get("plan.settings", date);
  const schedule = params.get("fees.schedule", date);
  const instruments = new Map(input.instruments.map((i) => [i.isin, i]));
  const orders = input.orders.filter((o) => o.date <= date);
  const availableCents = reservedBonusCents(input.cash, orders, date);
  const prices = new Map(Object.entries(input.quotes).map(([isin, q]) => [isin, q.priceE4]));
  const positions = computePositions(orders);
  const snapshot = valuePortfolio(positions, instruments, prices, Math.max(cashBalance(input.cash, date), 0));
  const bonusPocket = valuePortfolio(computePositions(orders.filter((o) => o.bonusId)), instruments, prices, availableCents);

  const held = [...positions.values()].filter((p) => p.qty > 0 && instruments.get(p.isin)?.kind === "stock").map((p) => p.isin);
  const candidates: BonusCandidate[] = [];
  const excluded: BonusEnvelope["excluded"] = [];
  for (const isin of new Set([...settings.candidates, ...held])) {
    const inst = instruments.get(isin);
    if (!inst) {
      excluded.push({ isin, name: isin, reason: "titre inconnu de l'application" });
      continue;
    }
    if (inst.kind !== "stock") continue;
    const quote = input.quotes[isin];
    const why = !inst.pea.eligible
      ? "non éligible PEA"
      : !plan.allowedMarkets.includes(inst.mic)
        ? `place ${inst.mic} non autorisée`
        : !quote
          ? "pas de cours récent"
          : null;
    if (why) {
      excluded.push({ isin, name: inst.name, reason: why });
      continue;
    }
    const lim = limitPrice(quote!.priceE4, rules.limitMarginBp, inst.tickE4);
    const one = costOf(1, lim, schedule);
    if (one.totalCents > availableCents) {
      excluded.push({ isin, name: inst.name, reason: `une action coûte ${formatEur(one.totalCents)}, plus que la prime disponible` });
      continue;
    }
    let maxQty = Math.floor((availableCents * 100) / lim);
    while (maxQty > 0 && costOf(maxQty, lim, schedule).totalCents > availableCents) maxQty -= 1;
    const line = snapshot.lines.find((l) => l.isin === isin);
    candidates.push({
      isin,
      ticker: inst.ticker,
      name: inst.name,
      sector: inst.sector ?? null,
      quote: quote!,
      limitPriceE4: lim,
      oneShareCostCents: one.totalCents,
      maxQty,
      heldQty: line?.qty ?? 0,
      weightBp: line?.weightBp ?? 0,
    });
  }
  return {
    date,
    bonusId: input.bonusId,
    availableCents,
    settings,
    limitMarginBp: rules.limitMarginBp,
    allowedMarkets: plan.allowedMarkets,
    snapshot,
    bonusPocket,
    candidates,
    excluded,
  };
}

export interface BonusPick {
  isin: string;
  qty: number;
  why?: string;
}

export interface BonusPlanCheck {
  ok: boolean;
  /** Erreurs bloquantes. */
  errors: string[];
  /** Dépassements des seuils habituels : signalés, non bloquants. */
  warnings: string[];
  orders: (SuggestedOrder & { why?: string })[];
  totalCents: Cents;
  leftoverCents: Cents;
  /** Poids après les achats, par ISIN, et part des actions dans le PEA. */
  weightsAfterBp: Record<string, Bp>;
  stocksWeightAfterBp: Bp;
}

/** Vérifie un plan d'achat pour une prime et le transforme en ordres conseillés (prix limite, frais). */
export function checkBonusPlan(env: BonusEnvelope, picks: BonusPick[], params: ParamStore, instruments: Instrument[]): BonusPlanCheck {
  const errors: string[] = [];
  const warnings: string[] = [];
  const schedule = params.get("fees.schedule", env.date);
  const byIsin = new Map(instruments.map((i) => [i.isin, i]));
  const cands = new Map(env.candidates.map((c) => [c.isin, c]));

  const merged = new Map<string, BonusPick>();
  for (const p of picks) {
    if (!Number.isSafeInteger(p.qty) || p.qty <= 0) {
      errors.push(`${p.isin} : quantité ${p.qty} invalide (actions entières uniquement)`);
      continue;
    }
    const prev = merged.get(p.isin);
    merged.set(p.isin, prev ? { ...prev, qty: prev.qty + p.qty } : { ...p });
  }
  if (merged.size === 0 && errors.length === 0) errors.push("aucun achat proposé");
  if (merged.size > env.settings.maxOrders) errors.push(`${merged.size} ordres pour ${env.settings.maxOrders} au maximum`);

  const orders: BonusPlanCheck["orders"] = [];
  for (const p of merged.values()) {
    const inst = byIsin.get(p.isin);
    const c = cands.get(p.isin);
    if (!inst) {
      errors.push(`${p.isin} : titre inconnu de l'application`);
      continue;
    }
    if (!c) {
      const ex = env.excluded.find((e) => e.isin === p.isin);
      errors.push(`${inst.name} : ${ex ? ex.reason : "ne fait pas partie des titres proposés pour la prime"}`);
      continue;
    }
    const sized = costOf(p.qty, c.limitPriceE4, schedule);
    if (sized.amountCents < env.settings.minOrderCents) {
      errors.push(`${inst.name} : ordre de ${formatEur(sized.amountCents)}, sous le minimum de ${formatEur(env.settings.minOrderCents)}`);
    }
    orders.push({
      isin: inst.isin,
      ticker: inst.ticker,
      name: inst.name,
      qty: p.qty,
      limitPriceE4: c.limitPriceE4,
      amountCents: sized.amountCents,
      feeCents: sized.fee.fee,
      feeBp: sized.fee.feeBp,
      feeCappedByLaw: sized.fee.cappedByLaw,
      totalCents: sized.totalCents,
      quote: c.quote,
      why: p.why,
    });
  }
  const totalCents = orders.reduce((s, o) => s + o.totalCents, 0);
  if (totalCents > env.availableCents) {
    errors.push(`total ${formatEur(totalCents)} au prix limite, frais compris, pour ${formatEur(env.availableCents)} disponibles`);
  }

  // Poids après achats (au prix limite, pire cas), pour information.
  const snap = env.snapshot;
  const totalAfter = snap.totalValueCents - orders.reduce((s, o) => s + o.feeCents, 0);
  const weightsAfterBp: Record<string, Bp> = {};
  const values = new Map(snap.lines.map((l) => [l.isin, l.valueCents]));
  for (const o of orders) values.set(o.isin, (values.get(o.isin) ?? 0) + o.amountCents);
  let stocksValue = 0;
  for (const [isin, v] of values) {
    weightsAfterBp[isin] = shareBp(v, totalAfter);
    if (byIsin.get(isin)?.kind === "stock") stocksValue += v;
  }
  const stocksWeightAfterBp = shareBp(stocksValue, totalAfter);
  for (const o of orders) {
    const w = weightsAfterBp[o.isin] ?? 0;
    if (w > env.settings.infoMaxWeightPerStockBp) {
      warnings.push(`${o.name} pèsera ${formatBp(w)} du PEA (seuil habituel ${formatBp(env.settings.infoMaxWeightPerStockBp)}, levé pour les primes)`);
    }
  }
  if (stocksWeightAfterBp > env.settings.infoMaxStocksTotalBp) {
    warnings.push(
      `les actions pèseront ${formatBp(stocksWeightAfterBp)} du PEA entier (seuil habituel ${formatBp(env.settings.infoMaxStocksTotalBp)}, levé pour les primes)`,
    );
  }
  return {
    ok: errors.length === 0,
    errors,
    warnings,
    orders,
    totalCents,
    leftoverCents: env.availableCents - totalCents,
    weightsAfterBp,
    stocksWeightAfterBp,
  };
}

/** Dossier à coller dans Claude : contexte, contraintes, titres proposés, format de réponse attendu. */
export function bonusDossier(env: BonusEnvelope, instruments: Instrument[]): string {
  const byIsin = new Map(instruments.map((i) => [i.isin, i]));
  const s = env.snapshot;
  const lines = s.lines
    .slice()
    .sort((a, b) => b.valueCents - a.valueCents)
    .map((l) => `- ${byIsin.get(l.isin)?.name ?? l.isin} (${l.isin}) : ${l.qty} × ${formatPrice(l.priceE4)} = ${formatEur(l.valueCents)}, ${formatBp(l.weightBp)} du PEA`);
  const cands = env.candidates.map(
    (c) =>
      `- ${c.name} (${c.ticker}, ${c.isin}, ${c.sector ?? "secteur inconnu"}) : cours ${formatPrice(c.quote.priceE4)} au ${c.quote.asOf.slice(0, 10)} (${c.quote.source}), prix limite ${formatPrice(c.limitPriceE4)}, 1 action = ${formatEur(c.oneShareCostCents)} frais compris, jusqu'à ${c.maxQty} actions${c.heldQty > 0 ? `, déjà ${c.heldQty} détenues (${formatBp(c.weightBp)})` : ""}`,
  );
  const excluded = env.excluded.map((e) => `- ${e.name} : ${e.reason}`);
  const bonusLines = env.bonusPocket.lines.map((l) => `- ${byIsin.get(l.isin)?.name ?? l.isin} : ${l.qty} × ${formatPrice(l.priceE4)} = ${formatEur(l.valueCents)}`);
  const payload = {
    date: env.date,
    bonusId: env.bonusId,
    availableCents: env.availableCents,
    maxOrders: env.settings.maxOrders,
    minOrderCents: env.settings.minOrderCents,
    candidates: env.candidates.map((c) => ({ isin: c.isin, name: c.name, limitPriceE4: c.limitPriceE4, oneShareCostCents: c.oneShareCostCents, maxQty: c.maxQty })),
  };
  return [
    `Prime à investir en actions dans mon PEA, le ${env.date}.`,
    "",
    "Ce que je te demande : choisis les actions à acheter avec cette prime selon l'actualité récente des sociétés et des marchés (résultats, guidances, annonces, valorisation). Cherche les nouvelles des 4 dernières semaines et cite tes sources avec leur date. Le but est d'avancer plus vite sur certaines lignes, y compris les plus chères.",
    "",
    "Contraintes (vérifiées par l'application, une réponse qui ne les respecte pas sera refusée) :",
    `- Montant disponible : ${formatEur(env.availableCents)}, frais compris, au prix limite indiqué.`,
    `- Au plus ${env.settings.maxOrders} titres différents, actions entières uniquement, au moins ${formatEur(env.settings.minOrderCents)} par ordre.`,
    "- Uniquement des titres de la liste ci-dessous.",
    `- Mes règles habituelles (${formatBp(env.settings.infoMaxWeightPerStockBp)} par ligne, ${formatBp(env.settings.infoMaxStocksTotalBp)} d'actions) sont levées pour les primes ; signale quand même une concentration qui te paraît excessive.`,
    "",
    "Mon PEA a deux poches. La poche mensuelle suit sa propre stratégie et ne doit pas guider ce choix. La poche des primes est libre et sert à avancer plus vite sur des actions, y compris les plus chères.",
    "",
    "Poche des primes, actions déjà achetées :",
    ...(bonusLines.length > 0 ? bonusLines : ["- aucune pour l'instant"]),
    "",
    `PEA entier, pour juger la concentration (${formatEur(s.totalValueCents)}, dont ${formatEur(s.cashCents)} d'espèces) :`,
    ...(lines.length > 0 ? lines : ["- aucune ligne"]),
    "",
    "Titres possibles :",
    ...cands,
    ...(excluded.length > 0 ? ["", "Titres écartés :", ...excluded] : []),
    "",
    "Réponds en deux parties :",
    "1. Ton analyse en français : pour chaque titre retenu, ce qui le justifie dans l'actualité (avec sources datées), le principal risque, et ce qui invaliderait le choix. Dis aussi pourquoi tu écartes les autres grands candidats.",
    "2. Un bloc JSON seul, exactement de cette forme :",
    "```json",
    '{"bonusId": "' + env.bonusId + '", "orders": [{"isin": "FR0000120271", "qty": 3, "why": "une phrase"}], "summary": "deux phrases"}',
    "```",
    "",
    "Rappel : c'est une aide à la décision, pas un conseil en investissement personnalisé ; je reste seul juge de chaque ordre.",
    "",
    "Données pour vérification :",
    "```json",
    JSON.stringify(payload),
    "```",
  ].join("\n");
}

export interface ParsedBonusAnswer {
  bonusId: string | null;
  picks: BonusPick[];
  summary: string | null;
}

/** Extrait le bloc JSON de la réponse collée (le dernier bloc qui contient « orders »). */
export function parseBonusAnswer(text: string): ParsedBonusAnswer {
  const blocks = [...text.matchAll(/```(?:json)?\s*([\s\S]*?)```/g)].map((m) => m[1]!.trim());
  if (blocks.length === 0) {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start !== -1 && end > start) blocks.push(text.slice(start, end + 1));
  }
  const candidate = blocks.reverse().find((b) => b.includes('"orders"'));
  if (!candidate) throw new BonusError("aucun bloc JSON avec « orders » dans la réponse");
  let data: unknown;
  try {
    data = JSON.parse(candidate);
  } catch {
    throw new BonusError("le bloc JSON de la réponse est mal formé");
  }
  const obj = data as { bonusId?: unknown; orders?: unknown; summary?: unknown };
  if (!Array.isArray(obj.orders)) throw new BonusError("« orders » doit être une liste");
  const picks: BonusPick[] = obj.orders.map((o, i) => {
    const r = o as { isin?: unknown; qty?: unknown; why?: unknown };
    if (typeof r.isin !== "string" || !/^[A-Z]{2}[A-Z0-9]{9}\d$/.test(r.isin)) throw new BonusError(`ordre ${i + 1} : ISIN invalide`);
    if (typeof r.qty !== "number") throw new BonusError(`ordre ${i + 1} : quantité manquante`);
    return { isin: r.isin, qty: r.qty, why: typeof r.why === "string" ? r.why : undefined };
  });
  return {
    bonusId: typeof obj.bonusId === "string" ? obj.bonusId : null,
    picks,
    summary: typeof obj.summary === "string" ? obj.summary : null,
  };
}
