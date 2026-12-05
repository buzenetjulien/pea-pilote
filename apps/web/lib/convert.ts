/**
 * Conversion entre les lignes de la base (BigInt, Date) et les types de @pea/core (entiers, dates ISO).
 */
import type { CashMovement as DbCash, Instrument as DbInstrument, Order as DbOrder, Parameter as DbParameter, Quote as DbQuote } from "@prisma/client";
import type { CashMovement, DatedParam, ExecutedOrder, Instrument, ParamKey, Quote } from "@pea/core";

export function toIsoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function fromIsoDate(s: string): Date {
  return new Date(`${s}T00:00:00.000Z`);
}

export function big(n: number): bigint {
  if (!Number.isSafeInteger(n)) throw new Error(`entier attendu : ${n}`);
  return BigInt(n);
}

export function num(b: bigint): number {
  const n = Number(b);
  if (!Number.isSafeInteger(n)) throw new Error(`valeur hors limites : ${b}`);
  return n;
}

export function toParam(p: DbParameter): DatedParam {
  return {
    key: p.key as ParamKey,
    value: p.value,
    validFrom: toIsoDate(p.validFrom),
    validTo: p.validTo ? toIsoDate(p.validTo) : null,
    source: p.source,
    confirmed: p.confirmed,
    note: p.note ?? undefined,
  };
}

export function toInstrument(i: DbInstrument): Instrument {
  return {
    isin: i.isin,
    ticker: i.ticker,
    name: i.name,
    kind: i.kind,
    mic: i.mic,
    currency: i.currency,
    sector: i.sector ?? undefined,
    country: i.country ?? undefined,
    tickE4: i.tickE4,
    pea: { eligible: i.peaEligible, source: i.peaSource, checkedAt: toIsoDate(i.peaCheckedAt) },
  };
}

export function toOrder(o: DbOrder): ExecutedOrder {
  return {
    id: o.id, date: toIsoDate(o.date), isin: o.isin, side: o.side, qty: o.qty, priceE4: num(o.priceE4), feeCents: num(o.feeCents),
    bonusId: o.bonusId ?? undefined,
  };
}

export function toCash(c: DbCash): CashMovement {
  return { date: toIsoDate(c.date), kind: c.kind, amountCents: num(c.amountCents), orderId: c.orderId ?? undefined, label: c.label ?? undefined };
}

export function toQuote(q: DbQuote): Quote {
  return { priceE4: num(q.priceE4), asOf: q.asOf.toISOString(), source: q.source, delay: q.delay };
}
