/**
 * Prix limite et quantités entières.
 */
import { brokerageFee, type BrokerageFee } from "./fees";
import { assertInt, divCeil, divFloor, lineAmount, BP_PER_UNIT, type Bp, type Cents, type PriceE4 } from "./money";
import type { FeeSchedule } from "./params";

/** Prix limite conseillé : dernier cours majoré de `marginBp`, arrondi au pas de cotation supérieur. */
export function limitPrice(lastE4: PriceE4, marginBp: Bp, tickE4: PriceE4): PriceE4 {
  assertInt(lastE4, "dernier cours");
  assertInt(tickE4, "pas de cotation");
  if (lastE4 <= 0) throw new RangeError("le dernier cours doit être positif");
  if (tickE4 <= 0) throw new RangeError("le pas de cotation doit être positif");
  const raw = divCeil(lastE4 * (BP_PER_UNIT + marginBp), BP_PER_UNIT);
  return divCeil(raw, tickE4) * tickE4;
}

export interface SizedOrder {
  qty: number;
  limitPriceE4: PriceE4;
  /** Montant au prix limite (pire cas). */
  amountCents: Cents;
  fee: BrokerageFee;
  /** Montant + frais : ce que l'ordre peut coûter au plus. */
  totalCents: Cents;
}

function sized(qty: number, limitPriceE4: PriceE4, schedule: FeeSchedule): SizedOrder {
  const amountCents = lineAmount(qty, limitPriceE4);
  const fee = brokerageFee(amountCents, schedule);
  return { qty, limitPriceE4, amountCents, fee, totalCents: amountCents + fee.fee };
}

/** Plus grande quantité entière dont le coût (frais compris) ne dépasse pas `budget`. `null` si aucune. */
export function maxAffordable(budget: Cents, limitPriceE4: PriceE4, schedule: FeeSchedule): SizedOrder | null {
  assertInt(budget, "budget");
  if (budget <= 0) return null;
  let qty = divFloor(budget * 100, limitPriceE4);
  while (qty > 0) {
    const order = sized(qty, limitPriceE4, schedule);
    if (order.totalCents <= budget) return order;
    qty -= 1;
  }
  return null;
}

/**
 * Ordre sur l'ETF cœur : nombre de parts entières pour approcher le montant cible sans le dépasser
 * (montant hors frais), et sans dépasser les espèces disponibles (frais compris).
 */
export function sizeCoreOrder(
  targetCents: Cents,
  availableCashCents: Cents,
  limitPriceE4: PriceE4,
  schedule: FeeSchedule,
): SizedOrder | null {
  assertInt(targetCents, "montant cible");
  let qty = divFloor(Math.max(targetCents, 0) * 100, limitPriceE4);
  while (qty > 0) {
    const order = sized(qty, limitPriceE4, schedule);
    if (order.totalCents <= availableCashCents) return order;
    qty -= 1;
  }
  return null;
}

/** Coût (frais compris) d'une quantité donnée. */
export function costOf(qty: number, limitPriceE4: PriceE4, schedule: FeeSchedule): SizedOrder {
  assertInt(qty, "quantité");
  if (qty <= 0) throw new RangeError("quantité positive attendue");
  return sized(qty, limitPriceE4, schedule);
}
