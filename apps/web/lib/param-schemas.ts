/**
 * Validation des paramètres saisis dans l'application (un schéma par clé).
 */
import { z } from "zod";
import type { ParamKey } from "@pea/core";

const int = z.number().int();
const bp = int.min(0).max(10_000);
const cents = int.min(0);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const PARAM_SCHEMAS: Record<ParamKey, z.ZodType> = {
  "fees.schedule": z.object({
    name: z.string().min(1),
    tiers: z.array(z.object({ upToCents: cents.nullable(), rateBp: bp, fixedCents: cents, minCents: cents })).min(1)
      .refine((t) => t.at(-1)?.upToCents === null, "la dernière tranche doit être sans limite (upToCents: null)"),
    legalCapBp: bp.nullable(),
    subscriptionCentsPerYear: cents,
    subscriptionWaiverMinOrders: int.min(0).nullable(),
    custodyBpPerYear: bp,
    custodyPerLineCentsPerYear: cents,
  }),
  "rules.portfolio": z.object({
    maxWeightPerStockBp: bp, maxStocksTotalBp: bp, maxSectorInStocksBp: bp.min(1),
    sameSectorAllowedFromLines: int.min(0), maxOrdersPerMonth: int.min(1), feeThresholdBp: bp,
    limitMarginBp: bp, affordabilityHorizonMonths: int.min(1),
  }),
  "plan.settings": z.object({
    openingDate: isoDate,
    monthlyContributionCents: cents,
    investDayOfMonth: int.min(1).max(31),
    coreTargetCents: cents, coreTargetMinCents: cents, coreTargetMaxCents: cents,
    coreIsin: z.string().length(12),
    selectionMode: z.enum(["rotation", "rebalance", "targets"]),
    rotation: z.array(z.string().length(12)),
    targetWeightsInStocksBp: z.record(z.string(), bp),
    allowedMarkets: z.array(z.string().min(4)),
    secondOrderTargetsBp: z.record(z.string().length(12), bp).optional(),
    secondOrderFallback: z.enum(["core", "none"]).optional(),
  }).refine((p) => p.coreTargetMinCents <= p.coreTargetCents && p.coreTargetCents <= p.coreTargetMaxCents, "la cible ETF doit être entre le minimum et le maximum")
    .refine((p) => p.selectionMode !== "targets" || Object.keys(p.secondOrderTargetsBp ?? {}).length > 0, "le mode « cibles » demande au moins une ligne cible")
    .refine((p) => !(p.secondOrderTargetsBp && p.coreIsin in p.secondOrderTargetsBp), "l'ETF cœur ne peut pas être une ligne cible du second ordre")
    .refine((p) => Object.values(p.secondOrderTargetsBp ?? {}).reduce((s, v) => s + v, 0) <= 10_000, "la somme des poids cibles dépasse 100 %"),
  "market.hours": z.object({ timeZone: z.string(), open: z.string().regex(/^\d{2}:\d{2}$/), close: z.string().regex(/^\d{2}:\d{2}$/), holidays: z.array(isoDate) }),
  "data.settings": z.object({ quotesDailyCallLimit: int.min(0), closeFetchTime: z.string(), sheetSendTime: z.string(), dailyMoveAlertBp: bp }),
  "tax.pea": z.object({ incomeTaxBeforeLockBp: bp, socialLevyBp: bp, lockYears: int.min(0), contributionCapCents: cents }),
  "bonus.settings": z.object({
    maxOrders: int.min(1).max(20),
    candidates: z.array(z.string().length(12)),
    minOrderCents: cents,
    infoMaxWeightPerStockBp: bp,
    infoMaxStocksTotalBp: bp,
  }),
};

export const PARAM_LABELS: Record<ParamKey, string> = {
  "fees.schedule": "Frais de courtage, abonnement et droits de garde",
  "rules.portfolio": "Règles de construction",
  "plan.settings": "Plan : versement, ETF cœur, liste d'actions",
  "market.hours": "Horaires et jours fériés d'Euronext",
  "data.settings": "Données : quota, horaires des tâches, seuil d'alerte",
  "tax.pea": "Fiscalité du PEA",
  "bonus.settings": "Primes : nombre d'ordres, titres proposés, montant minimum",
};
