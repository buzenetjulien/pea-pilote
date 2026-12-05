/**
 * Fiscalité du PEA : date des 5 ans, plafond, retrait estimé.
 */
import { applyBp, divRoundHalfUp, type Cents } from "./money";
import type { IsoDate, TaxSettings } from "./params";

/** Ajoute `years` années à une date ISO (le 29 février devient le 28 si besoin). */
export function addYears(date: IsoDate, years: number): IsoDate {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const ty = y + years;
  const lastDay = new Date(Date.UTC(ty, m, 0)).getUTCDate();
  const day = Math.min(d, lastDay);
  return `${ty}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function utcMs(date: IsoDate): number {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, d);
}

/** Nombre de jours entre deux dates ISO (positif si `to` est après `from`). */
export function daysBetween(from: IsoDate, to: IsoDate): number {
  return Math.round((utcMs(to) - utcMs(from)) / 86_400_000);
}

export interface WithdrawalEstimate {
  asOf: IsoDate;
  lockDate: IsoDate;
  daysToLock: number;
  afterLock: boolean;
  valueCents: Cents;
  contributionsCents: Cents;
  gainCents: Cents;
  incomeTaxCents: Cents;
  socialLevyCents: Cents;
  netCents: Cents;
  /** Un retrait avant la date de blocage clôture le plan. */
  closesPlan: boolean;
}

/**
 * Montant net estimé si l'on retirait `withdrawalCents` (par défaut : tout) aujourd'hui.
 * La part de gain est proportionnelle : retrait × gain / valeur.
 */
export function estimateWithdrawal(
  asOf: IsoDate,
  openingDate: IsoDate,
  valueCents: Cents,
  contributionsCents: Cents,
  tax: TaxSettings,
  withdrawalCents: Cents = valueCents,
): WithdrawalEstimate {
  const lockDate = addYears(openingDate, tax.lockYears);
  const afterLock = asOf >= lockDate;
  const totalGain = valueCents - contributionsCents;
  const gainCents =
    totalGain > 0 && valueCents > 0 ? divRoundHalfUp(withdrawalCents * totalGain, valueCents) : 0;
  const incomeTaxCents = afterLock ? 0 : applyBp(gainCents, tax.incomeTaxBeforeLockBp);
  const socialLevyCents = applyBp(gainCents, tax.socialLevyBp);
  return {
    asOf,
    lockDate,
    daysToLock: Math.max(daysBetween(asOf, lockDate), 0),
    afterLock,
    valueCents: withdrawalCents,
    contributionsCents,
    gainCents,
    incomeTaxCents,
    socialLevyCents,
    netCents: withdrawalCents - incomeTaxCents - socialLevyCents,
    closesPlan: !afterLock,
  };
}

/** Marge restante sous le plafond de versements. */
export function remainingCap(contributionsCents: Cents, tax: TaxSettings): Cents {
  return Math.max(tax.contributionCapCents - contributionsCents, 0);
}
