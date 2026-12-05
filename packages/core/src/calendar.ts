/**
 * Calendrier : jour d'investissement du mois, décalé au premier jour de bourse s'il tombe un jour fermé.
 */
import type { IsoDate, MarketHours } from "./params";

function iso(y: number, m: number, d: number): IsoDate {
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export function isTradingDay(date: IsoDate, hours: MarketHours): boolean {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return wd !== 0 && wd !== 6 && !hours.holidays.includes(date);
}

/** Date de la fiche du mois : le jour d'investissement, ou le premier jour de bourse qui suit. */
export function sheetDateForMonth(year: number, month: number, investDay: number, hours: MarketHours): IsoDate {
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  for (let d = Math.min(investDay, lastDay); d <= lastDay; d += 1) {
    const date = iso(year, month, d);
    if (isTradingDay(date, hours)) return date;
  }
  // Aucun jour de bourse après le jour d'investissement : on prend le dernier jour de bourse du mois.
  for (let d = lastDay; d >= 1; d -= 1) {
    const date = iso(year, month, d);
    if (isTradingDay(date, hours)) return date;
  }
  throw new RangeError(`aucun jour de bourse en ${year}-${month}`);
}
