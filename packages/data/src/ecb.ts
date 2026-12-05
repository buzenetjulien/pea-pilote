/**
 * Banque centrale européenne : taux de change de référence (gratuit, sans clé).
 * https://data-api.ecb.europa.eu
 */
import { decimalToInt } from "./decimal";
import { ProviderError, type Fetcher, type FxRate } from "./types";

export const ECB_EURUSD_URL =
  "https://data-api.ecb.europa.eu/service/data/EXR/D.USD.EUR.SP00.A?lastNObservations=1&format=csvdata";

/** Analyse le CSV SDMX de la BCE (colonnes TIME_PERIOD et OBS_VALUE). */
export function parseEcbCsv(body: string): { date: string; value: string } | null {
  const lines = body.trim().split(/\r?\n/);
  const header = lines[0]?.split(",");
  if (!header) return null;
  const iDate = header.indexOf("TIME_PERIOD");
  const iVal = header.indexOf("OBS_VALUE");
  if (iDate < 0 || iVal < 0) throw new ProviderError("format CSV BCE inattendu");
  const rows = lines.slice(1).map((l) => l.split(",")).filter((c) => c[iVal]);
  const last = rows.at(-1);
  return last ? { date: last[iDate]!, value: last[iVal]! } : null;
}

export async function fetchEcbEurUsd(fetcher: Fetcher = fetch): Promise<FxRate | null> {
  const res = await fetcher(ECB_EURUSD_URL);
  if (!res.ok) throw new ProviderError(`BCE a répondu ${res.status}`);
  const obs = parseEcbCsv(await res.text());
  if (!obs) return null;
  return { pair: "EURUSD", rateE4: decimalToInt(obs.value, 4), date: obs.date, source: "BCE, taux de référence" };
}
