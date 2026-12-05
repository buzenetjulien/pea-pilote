/**
 * EODHD (https://eodhd.com) : offre gratuite = 20 appels par jour, cours différés de 15 min et clôtures.
 * Symboles : MNÉMONIQUE.PLACE, ex. DCAM.PA (Paris), ASML.AS (Amsterdam), ABI.BR (Bruxelles), EDP.LS (Lisbonne).
 */
import type { Quote } from "@pea/core";
import { decimalToInt } from "./decimal";
import { ProviderError, type Fetcher, type QuoteProvider } from "./types";

const BASE = "https://eodhd.com/api";

/** Suffixe EODHD pour un code MIC. */
export const EODHD_EXCHANGE_BY_MIC: Record<string, string> = {
  XPAR: "PA",
  XAMS: "AS",
  XBRU: "BR",
  XLIS: "LS",
  XETR: "XETRA",
  XMIL: "MI",
  XMAD: "MC",
};

export function eodhdSymbol(ticker: string, mic: string): string {
  const ex = EODHD_EXCHANGE_BY_MIC[mic];
  if (!ex) throw new ProviderError(`place ${mic} non gérée par le connecteur EODHD`);
  return `${ticker}.${ex}`;
}

interface RealTimeRow {
  code: string;
  timestamp: number | "NA";
  close: number | string | "NA";
  previousClose?: number | string | "NA";
}

/** Analyse la réponse de /real-time (un objet pour un symbole, un tableau pour plusieurs). */
export function parseRealTime(body: string, delay: string): Map<string, Quote> {
  const data = JSON.parse(body) as RealTimeRow | RealTimeRow[];
  const rows = Array.isArray(data) ? data : [data];
  const out = new Map<string, Quote>();
  for (const r of rows) {
    const price = r.close !== "NA" ? r.close : r.previousClose;
    if (price === undefined || price === "NA" || r.timestamp === "NA") continue;
    out.set(r.code, {
      priceE4: decimalToInt(price, 4),
      asOf: new Date(r.timestamp * 1000).toISOString(),
      source: "EODHD",
      delay: r.close !== "NA" ? delay : "clôture précédente",
    });
  }
  return out;
}

interface EodRow {
  date: string;
  close: number | string;
}

/** Analyse la réponse de /eod (historique de clôtures), renvoie la plus récente. */
export function parseEodLatest(symbol: string, body: string): Quote | null {
  const rows = JSON.parse(body) as EodRow[];
  if (!Array.isArray(rows) || rows.length === 0) return null;
  const last = rows.reduce((a, b) => (a.date > b.date ? a : b));
  return { priceE4: decimalToInt(last.close, 4), asOf: `${last.date}T17:35:00+01:00`, source: `EODHD (${symbol})`, delay: "clôture" };
}

export class EodhdProvider implements QuoteProvider {
  readonly name = "EODHD";

  constructor(
    private readonly apiKey: string,
    private readonly fetcher: Fetcher = fetch,
    private readonly delay = "différé 15 min",
  ) {
    if (!apiKey) throw new ProviderError("clé EODHD manquante (EODHD_API_KEY)");
  }

  /** Un appel par symbole (les symboles supplémentaires de `s=` comptent aussi dans le quota). */
  async latest(symbols: string[]): Promise<Map<string, Quote>> {
    if (symbols.length === 0) return new Map();
    const [first, ...rest] = symbols;
    const params = new URLSearchParams({ api_token: this.apiKey, fmt: "json" });
    if (rest.length > 0) params.set("s", rest.join(","));
    const res = await this.fetcher(`${BASE}/real-time/${encodeURIComponent(first!)}?${params}`);
    if (!res.ok) throw new ProviderError(`EODHD a répondu ${res.status}`);
    return parseRealTime(await res.text(), this.delay);
  }
}
