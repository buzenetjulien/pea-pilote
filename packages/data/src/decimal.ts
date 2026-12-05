/** Convertit un nombre décimal reçu d'une API (chaîne ou nombre JSON) en entier à `decimals` décimales, sans flottant. */
export function decimalToInt(value: string | number, decimals: number): number {
  const s = typeof value === "number" ? numberToPlainString(value) : value.trim();
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(s);
  if (!m) throw new Error(`nombre illisible : ${value}`);
  const [, sign, int, frac = ""] = m;
  // arrondi au demi supérieur sur la décimale suivante
  const kept = frac.slice(0, decimals).padEnd(decimals, "0");
  let n = Number(int) * 10 ** decimals + Number(kept || "0");
  if ((frac[decimals] ?? "0") >= "5") n += 1;
  return sign === "-" ? -n : n;
}

function numberToPlainString(n: number): string {
  if (!Number.isFinite(n)) throw new Error(`nombre invalide : ${n}`);
  // toString peut produire une notation exponentielle pour de très petits nombres
  return Math.abs(n) < 1e-6 && n !== 0 ? n.toFixed(10) : String(n);
}
