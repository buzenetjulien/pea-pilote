/**
 * Mise en forme de la fiche d'ordre du mois (texte et HTML pour l'e-mail), lisible sur mobile.
 */
import type { MonthlySheet, SuggestedOrder } from "./engine";
import { formatBp, formatEur, formatPrice, shareBp } from "./money";
import type { Instrument } from "./portfolio";

export interface RenderContext {
  instruments: Map<string, Instrument>;
  /** Lignes de contexte de marché déjà rédigées (chiffres sourcés et datés). */
  marketContext: string[];
  /** Événements à venir sur les lignes détenues (résultats, dividendes). */
  upcoming: string[];
  /** Performance depuis l'origine comparée à l'ETF Monde, si disponible. */
  performanceLine?: string;
  /** Justification d'analyste de la dernière thèse validée (5 lignes max), si disponible. */
  stockRationale?: { score?: string; lines: string[]; mainRisk?: string; thesisDate?: string };
}

export const SHEET_DISCLAIMER =
  "Informations à but pédagogique, pas un conseil en investissement personnalisé : c'est toi qui passes les ordres.";

export const PRACTICAL_TIPS = [
  "Ordres à cours limité uniquement, jamais au marché.",
  "Évite les 15 premières minutes après l'ouverture (9 h – 9 h 15).",
];

function orderLines(o: SuggestedOrder, inst: Instrument | undefined): string[] {
  return [
    `${o.name} — ISIN ${o.isin} — mnémonique ${o.ticker}${inst ? ` (${inst.mic})` : ""}`,
    `Quantité : ${o.qty} — prix limite : ${formatPrice(o.limitPriceE4)} (dernier cours ${formatPrice(o.quote.priceE4)}, ${o.quote.delay}, ${o.quote.source})`,
    `Montant au plus : ${formatEur(o.amountCents)} — frais estimés : ${formatEur(o.feeCents)} (${formatBp(o.feeBp)}${o.feeCappedByLaw ? ", plafond légal PEA" : ""}) — total : ${formatEur(o.totalCents)}`,
  ];
}

export interface RenderedSheet {
  subject: string;
  sections: { title: string; lines: string[] }[];
  text: string;
  html: string;
}

export function renderSheet(sheet: MonthlySheet, ctx: RenderContext): RenderedSheet {
  const sections: { title: string; lines: string[] }[] = [];

  sections.push({
    title: "Contexte de marché",
    lines: ctx.marketContext.length > 0 ? ctx.marketContext.slice(0, 4) : ["Contexte de marché non disponible ce mois-ci."],
  });

  const etf = sheet.etf.order;
  sections.push({
    title: "Ordre n°1 — ETF cœur",
    lines: etf ? orderLines(etf, ctx.instruments.get(etf.isin)) : [`Pas d'ordre ETF ce mois-ci : ${sheet.etf.reason}.`],
  });

  const stockLines: string[] = [];
  const second = sheet.secondEtf ?? null;
  if (second) {
    const o = second.order;
    stockLines.push(...orderLines(o, ctx.instruments.get(o.isin)));
    stockLines.push(`Pourquoi : ${second.reason}.`);
    if (sheet.stock.kind === "wait" && sheet.stock.candidateName) {
      stockLines.push(
        `Action la mieux placée : ${sheet.stock.candidateName}` +
          (sheet.stock.monthsUntilPossible !== null ? `, achat possible dans ${sheet.stock.monthsUntilPossible} mois à cours constants.` : "."),
      );
    }
  } else if (sheet.stock.kind === "buy") {
    const o = sheet.stock.order;
    stockLines.push(...orderLines(o, ctx.instruments.get(o.isin)));
    if (ctx.stockRationale) {
      if (ctx.stockRationale.score) stockLines.push(`Score : ${ctx.stockRationale.score}`);
      stockLines.push(...ctx.stockRationale.lines.slice(0, 5));
      if (ctx.stockRationale.mainRisk) stockLines.push(`Principal risque : ${ctx.stockRationale.mainRisk}`);
      if (ctx.stockRationale.thesisDate) stockLines.push(`Thèse du ${ctx.stockRationale.thesisDate}.`);
    } else {
      stockLines.push("Thèse d'investissement pas encore rédigée pour cette valeur (module d'analyse : phase 3).");
    }
    if (sheet.trace.some((t) => t.includes("exonération"))) {
      stockLines.push(
        `Ordre maintenu malgré des frais de ${formatBp(o.feeBp)} : sans lui, l'exonération de l'abonnement annuel (${formatEur(sheet.subscription.costIfNotWaived)}) devient impossible.`,
      );
    }
  } else {
    stockLines.push(`Attendre ce mois-ci${sheet.stock.candidateName ? ` (prochaine valeur : ${sheet.stock.candidateName})` : ""}.`);
    stockLines.push(`Raison : ${sheet.stock.reason}.`);
    if (sheet.stock.monthsUntilPossible !== null) {
      stockLines.push(`Achat possible dans ${sheet.stock.monthsUntilPossible} mois, à cours constants.`);
    } else if (sheet.stock.candidateName) {
      stockLines.push("Achat impossible dans les 36 prochains mois à cours constants : revoir la liste.");
    }
  }
  const secondTitle = !second ? "Ordre n°2 — Action" : second.role === "secondary" ? "Ordre n°2 — ETF secondaire" : "Ordre n°2 — Complément ETF cœur";
  sections.push({ title: secondTitle, lines: stockLines });

  const p = sheet.portfolioAfter;
  const gain = p.lines.reduce((s, l) => s + l.unrealizedGainCents, 0);
  const portfolio: string[] = [
    `Valeur estimée après les ordres : ${formatEur(p.totalValueCents)} — total versé : ${formatEur(sheet.totalContributionsCents)}`,
    `Plus-value latente : ${formatEur(gain)}`,
  ];
  if (ctx.performanceLine) portfolio.push(ctx.performanceLine);
  const bp = sheet.bonusPocket;
  if (bp && bp.totalValueCents > 0) {
    portfolio.push(`Poche des primes, suivie à part : ${formatEur(bp.totalValueCents)}, dont ${formatEur(bp.cashCents)} pas encore investis.`);
  }
  portfolio.push(
    `Répartition : ETF ${formatBp(p.etfWeightBp)} — actions ${formatBp(p.stocksWeightBp)} — espèces ${formatBp(p.cashWeightBp)}`,
  );
  for (const l of p.lines) {
    portfolio.push(`${ctx.instruments.get(l.isin)?.name ?? l.isin} : ${l.qty} × ${formatPrice(l.priceE4)} = ${formatEur(l.valueCents)} (${formatBp(l.weightBp)})`);
  }
  for (const a of sheet.concentration) portfolio.push(`${a.level === "warning" ? "Alerte" : "Info"} : ${a.message}`);
  sections.push({ title: "État du portefeuille", lines: portfolio });

  const kitty: string[] = [`Solde après les ordres : ${formatEur(sheet.kittyAfterCents)}`];
  if (sheet.nextStock) {
    kitty.push(
      `Prochaine action prévue : ${sheet.nextStock.name}` +
        (sheet.nextStock.monthsUntilPossible !== null ? `, achat possible dans ${sheet.nextStock.monthsUntilPossible} mois` : ", hors de portée pour l'instant"),
    );
  }
  for (const o of sheet.outOfReach) {
    kitty.push(`${o.name} : une action coûte ${formatEur(o.oneShareCostCents)} frais compris, au-delà des ${formatEur(o.reachableCents)} atteignables en 3 mois.`);
  }
  const sub = sheet.subscription;
  if (sub.required !== null) {
    kitty.push(
      sub.waived
        ? `Abonnement annuel offert cette année (${sub.ordersSoFar} ordres).`
        : sub.reachable
          ? `Abonnement : ${sub.ordersSoFar} ordre(s) cette année sur ${sub.required} pour l'exonération.`
          : `Abonnement : exonération hors d'atteinte cette année (${formatEur(sub.costIfNotWaived)}).`,
    );
  }
  sections.push({ title: "Cagnotte satellite", lines: kitty });

  sections.push({
    title: "À surveiller ce mois-ci",
    lines: ctx.upcoming.length > 0 ? ctx.upcoming : ["Aucun événement connu sur les lignes détenues."],
  });

  if (sheet.unconfirmedParams.length > 0) {
    sections.push({
      title: "Paramètres à confirmer",
      lines: [`Calcul fait avec des paramètres non confirmés : ${sheet.unconfirmedParams.join(", ")}.`],
    });
  }

  sections.push({ title: "Rappels", lines: [...PRACTICAL_TIPS, SHEET_DISCLAIMER] });

  const subject = `Fiche d'ordre du ${frenchDate(sheet.date)} — ${etf ? `${etf.qty} ${etf.ticker}` : "pas d'ETF"}${
    sheet.stock.kind === "buy"
      ? ` + ${sheet.stock.order.qty} ${sheet.stock.order.ticker}`
      : second
        ? ` + ${second.order.qty} ${second.order.ticker}`
        : ", action : attendre"
  }`;

  const text = [subject, "", ...sections.flatMap((s) => [s.title.toUpperCase(), ...s.lines.map((l) => `- ${l}`), ""])].join("\n");
  const html = `<!doctype html><html lang="fr"><body style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:560px;margin:0 auto;padding:16px;color:#1a1a1a;line-height:1.45">
<h1 style="font-size:20px;margin:0 0 12px">${escapeHtml(subject)}</h1>
${sections
  .map(
    (s) =>
      `<h2 style="font-size:16px;margin:20px 0 6px">${escapeHtml(s.title)}</h2><ul style="padding-left:18px;margin:0">${s.lines
        .map((l) => `<li style="margin:2px 0">${escapeHtml(l)}</li>`)
        .join("")}</ul>`,
  )
  .join("\n")}
</body></html>`;
  return { subject, sections, text, html };
}

const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

export function frenchDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  return `${d === 1 ? "1er" : d} ${MONTHS[m - 1]} ${y}`;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Performance en pb d'une valeur par rapport au total versé. */
export function performanceBp(valueCents: number, contributedCents: number): number {
  return contributedCents === 0 ? 0 : shareBp(valueCents - contributedCents, contributedCents);
}
