/**
 * Arithmétique monétaire en entiers, sans aucun flottant.
 *
 * - Montants en euros : centimes (`Cents`).
 * - Cours unitaires : dix-millièmes d'euro (`PriceE4`), car certains cours ont plus de 2 décimales.
 * - Taux : points de base (`Bp`), 1 % = 100 pb.
 *
 * Les types sont des `number` entiers vérifiés (sûrs jusqu'à 9e15, soit 90 000 milliards d'euros).
 */

export type Cents = number;
export type PriceE4 = number;
export type Bp = number;

export const BP_PER_UNIT = 10_000;

export class MoneyError extends Error {}

export function assertInt(value: number, label = "valeur"): void {
  if (!Number.isSafeInteger(value)) {
    throw new MoneyError(`${label} doit être un entier sûr, reçu ${value}`);
  }
}

/** Division entière arrondie au plus proche, demi vers le haut (valeurs positives ou négatives symétriques). */
export function divRoundHalfUp(numerator: number, denominator: number): number {
  assertInt(numerator, "numérateur");
  assertInt(denominator, "dénominateur");
  if (denominator === 0) throw new MoneyError("division par zéro");
  const sign = Math.sign(numerator) * Math.sign(denominator);
  const n = Math.abs(numerator);
  const d = Math.abs(denominator);
  const q = Math.floor(n / d);
  const r = n - q * d;
  const rounded = r * 2 >= d ? q + 1 : q;
  return sign * rounded;
}

/** Division entière arrondie vers le haut (pour des valeurs positives). */
export function divCeil(numerator: number, denominator: number): number {
  assertInt(numerator, "numérateur");
  assertInt(denominator, "dénominateur");
  if (numerator < 0 || denominator <= 0) throw new MoneyError("divCeil attend des valeurs positives");
  return Math.floor((numerator + denominator - 1) / denominator);
}

/** Division entière arrondie vers le bas (pour des valeurs positives). */
export function divFloor(numerator: number, denominator: number): number {
  assertInt(numerator, "numérateur");
  assertInt(denominator, "dénominateur");
  if (numerator < 0 || denominator <= 0) throw new MoneyError("divFloor attend des valeurs positives");
  return Math.floor(numerator / denominator);
}

/** Applique un taux en points de base à un montant en centimes, arrondi au centime (demi vers le haut). */
export function applyBp(amount: Cents, rate: Bp): Cents {
  assertInt(amount, "montant");
  assertInt(rate, "taux");
  return divRoundHalfUp(amount * rate, BP_PER_UNIT);
}

/** Montant en centimes de `qty` titres au cours `price` (dix-millièmes d'euro), arrondi au centime. */
export function lineAmount(qty: number, price: PriceE4): Cents {
  assertInt(qty, "quantité");
  assertInt(price, "cours");
  return divRoundHalfUp(qty * price, 100);
}

/** Convertit des centimes en dix-millièmes d'euro. */
export function centsToE4(amount: Cents): PriceE4 {
  assertInt(amount, "montant");
  return amount * 100;
}

/** Part d'un montant dans un total, en points de base, arrondie au plus proche. 0 si le total est nul. */
export function shareBp(part: Cents, total: Cents): Bp {
  assertInt(part, "part");
  assertInt(total, "total");
  if (total === 0) return 0;
  return divRoundHalfUp(part * BP_PER_UNIT, total);
}

/** Formate des centimes en euros, à la française : 1 234,56 €. */
export function formatEur(amount: Cents): string {
  assertInt(amount, "montant");
  const sign = amount < 0 ? "−" : "";
  const abs = Math.abs(amount);
  const euros = Math.floor(abs / 100);
  const cents = abs % 100;
  const eurosStr = euros.toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return `${sign}${eurosStr},${cents.toString().padStart(2, "0")} €`;
}

/** Formate un cours en dix-millièmes d'euro, avec 2 à 4 décimales selon la précision utile. */
export function formatPrice(price: PriceE4): string {
  assertInt(price, "cours");
  const euros = Math.floor(price / BP_PER_UNIT);
  let frac = (price % BP_PER_UNIT).toString().padStart(4, "0");
  while (frac.length > 2 && frac.endsWith("0")) frac = frac.slice(0, -1);
  const eurosStr = euros.toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return `${eurosStr},${frac} €`;
}

/** Formate un taux en points de base : 1860 → « 18,6 % ». */
export function formatBp(rate: Bp): string {
  assertInt(rate, "taux");
  const sign = rate < 0 ? "−" : "";
  const abs = Math.abs(rate);
  const whole = Math.floor(abs / 100);
  let frac = (abs % 100).toString().padStart(2, "0");
  while (frac.length > 0 && frac.endsWith("0")) frac = frac.slice(0, -1);
  return `${sign}${whole}${frac ? "," + frac : ""} %`;
}

/** Lit une saisie en euros (« 12,34 » ou « 12.34 ») en centimes, sans flottant. */
export function parseEurToCents(input: string): Cents {
  return parseDecimal(input, 2);
}

/** Lit un cours saisi (« 5,1234 ») en dix-millièmes d'euro, sans flottant. */
export function parsePriceE4(input: string): PriceE4 {
  return parseDecimal(input, 4);
}

function parseDecimal(input: string, decimals: number): number {
  const cleaned = input.trim().replace(/[\s  €]/g, "").replace(",", ".");
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(cleaned);
  if (!match) throw new MoneyError(`montant illisible : « ${input} »`);
  const [, sign, intPart, fracPart = ""] = match;
  if (fracPart.length > decimals) {
    throw new MoneyError(`trop de décimales (max ${decimals}) : « ${input} »`);
  }
  const value = Number(intPart) * 10 ** decimals + Number(fracPart.padEnd(decimals, "0") || "0");
  assertInt(value, "montant");
  return sign === "-" ? -value : value;
}
