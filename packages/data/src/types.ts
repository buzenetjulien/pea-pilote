import type { Quote } from "@pea/core";

/** Un fournisseur de cours. Chaque cours renvoyé porte sa source, son horodatage et son retard. */
export interface QuoteProvider {
  readonly name: string;
  /** Dernier cours connu pour chaque symbole demandé (clé = symbole du fournisseur). */
  latest(symbols: string[]): Promise<Map<string, Quote>>;
}

export interface FxRate {
  pair: "EURUSD";
  /** Taux en dix-millièmes (1,0850 → 10 850). */
  rateE4: number;
  date: string;
  source: string;
}

export type Fetcher = (url: string) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

export class ProviderError extends Error {}
