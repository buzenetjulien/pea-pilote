/**
 * Heures d'ouverture d'Euronext (heure de Paris), pour décider si l'on rafraîchit les cours.
 * Les horaires viennent des paramètres ; cette fonction ne fait que les appliquer.
 */
export interface SessionHours {
  /** « 09:00 » */
  open: string;
  /** « 17:30 » */
  close: string;
  /** Jours fériés de la place (AAAA-MM-JJ). */
  holidays: string[];
}

/** Date et heure à Paris pour un instant donné. */
export function parisParts(instant: Date): { date: string; time: string; weekday: number } {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", weekday: "short", hourCycle: "h23",
  });
  const parts = Object.fromEntries(fmt.formatToParts(instant).map((p) => [p.type, p.value]));
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(parts.weekday!);
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}`, weekday };
}

export function isMarketOpen(instant: Date, hours: SessionHours): boolean {
  const { date, time, weekday } = parisParts(instant);
  if (weekday === 0 || weekday === 6) return false;
  if (hours.holidays.includes(date)) return false;
  return time >= hours.open && time < hours.close;
}
