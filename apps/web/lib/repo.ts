/**
 * Accès aux données et opérations métier (enregistrement d'un ordre, d'un versement, d'un paramètre).
 */
import {
  cashMovementForOrder,
  computePositions,
  ParamStore,
  validateOrder,
  type CashKind,
  type DatedParam,
  type ExecutedOrder,
  type Instrument,
  type ParamKey,
  type Quote,
} from "@pea/core";
import { db } from "./db";
import { big, fromIsoDate, toCash, toInstrument, toOrder, toParam, toQuote } from "./convert";

export async function loadParams(): Promise<ParamStore> {
  const rows = await db.parameter.findMany({ orderBy: { validFrom: "asc" } });
  return new ParamStore(rows.map(toParam));
}

export async function loadInstruments(): Promise<Instrument[]> {
  const rows = await db.instrument.findMany({ orderBy: { name: "asc" } });
  return rows.map(toInstrument);
}

export async function loadOrders(): Promise<ExecutedOrder[]> {
  const rows = await db.order.findMany({ orderBy: [{ date: "asc" }, { createdAt: "asc" }] });
  return rows.map(toOrder);
}

export async function loadCash() {
  const rows = await db.cashMovement.findMany({ orderBy: [{ date: "asc" }, { createdAt: "asc" }] });
  return rows.map(toCash);
}

/** Dernier cours connu de chaque titre, à une date (incluse). */
export async function latestQuotes(asOf?: Date): Promise<Record<string, Quote>> {
  const rows = await db.quote.findMany({
    where: asOf ? { asOf: { lte: asOf } } : undefined,
    orderBy: { asOf: "desc" },
    distinct: ["isin"],
  });
  return Object.fromEntries(rows.map((r) => [r.isin, toQuote(r)]));
}

/** Les deux derniers cours de chaque titre (pour les variations quotidiennes). */
export async function lastTwoQuotes(isins: string[]): Promise<Map<string, Quote[]>> {
  const out = new Map<string, Quote[]>();
  for (const isin of isins) {
    const rows = await db.quote.findMany({ where: { isin }, orderBy: { asOf: "desc" }, take: 2 });
    out.set(isin, rows.map(toQuote));
  }
  return out;
}

export class InputError extends Error {}

/** Enregistre un ordre exécuté et son mouvement d'espèces, après validation (éligibilité PEA, quantité entière…). */
export async function recordOrder(
  input: Omit<ExecutedOrder, "id">,
  origin: "manual" | "csv" | "pdf" = "manual",
  note?: string,
): Promise<string> {
  const [instrumentRow, orders] = await Promise.all([db.instrument.findUnique({ where: { isin: input.isin } }), loadOrders()]);
  if (input.bonusId && !(await db.bonus.findUnique({ where: { id: input.bonusId } }))) throw new InputError("prime inconnue");
  const held = computePositions(orders).get(input.isin)?.qty ?? 0;
  try {
    validateOrder({ ...input, id: "new" }, instrumentRow ? toInstrument(instrumentRow) : undefined, held);
  } catch (e) {
    throw new InputError((e as Error).message);
  }
  const sheet = await db.monthlySheet.findFirst({
    where: { date: { gte: fromIsoDate(`${input.date.slice(0, 7)}-01`), lte: fromIsoDate(input.date) } },
    orderBy: { date: "desc" },
  });
  const order = await db.$transaction(async (tx) => {
    const created = await tx.order.create({
      data: {
        date: fromIsoDate(input.date),
        isin: input.isin,
        side: input.side,
        qty: input.qty,
        priceE4: big(input.priceE4),
        feeCents: big(input.feeCents),
        origin,
        note,
        sheetId: input.bonusId ? undefined : sheet?.id,
        bonusId: input.bonusId,
      },
    });
    const mv = cashMovementForOrder({ ...input, id: created.id });
    await tx.cashMovement.create({
      data: { date: fromIsoDate(mv.date), kind: mv.kind, amountCents: big(mv.amountCents), orderId: created.id },
    });
    await tx.auditLog.create({ data: { action: "order.create", detail: `${input.side} ${input.qty} ${input.isin} le ${input.date}` } });
    return created;
  });
  return order.id;
}

export async function deleteOrder(id: string): Promise<void> {
  await db.$transaction([
    db.order.delete({ where: { id } }),
    db.auditLog.create({ data: { action: "order.delete", detail: id } }),
  ]);
}

export async function recordCash(date: string, kind: CashKind, amountCents: number, label?: string): Promise<void> {
  if (kind === "buy" || kind === "sell") throw new InputError("les achats et ventes passent par la saisie d'un ordre");
  if (kind === "bonus") throw new InputError("une prime se saisit dans l'onglet Primes");
  if (!Number.isSafeInteger(amountCents) || amountCents === 0) throw new InputError("montant invalide");
  await db.$transaction([
    db.cashMovement.create({ data: { date: fromIsoDate(date), kind, amountCents: big(amountCents), label } }),
    db.auditLog.create({ data: { action: "cash.create", detail: `${kind} ${amountCents} le ${date}` } }),
  ]);
}

/**
 * Ajoute une nouvelle version d'un paramètre. La version en cours se termine la veille de la nouvelle.
 * On ne modifie jamais une version existante : l'historique reste reproductible.
 */
export async function addParamVersion(p: Omit<DatedParam, "validTo">): Promise<void> {
  const from = fromIsoDate(p.validFrom);
  await db.$transaction(async (tx) => {
    const current = await tx.parameter.findFirst({
      where: { key: p.key, validFrom: { lt: from }, OR: [{ validTo: null }, { validTo: { gt: from } }] },
      orderBy: { validFrom: "desc" },
    });
    if (current) await tx.parameter.update({ where: { id: current.id }, data: { validTo: from } });
    const later = await tx.parameter.findFirst({ where: { key: p.key, validFrom: { gte: from } }, orderBy: { validFrom: "asc" } });
    await tx.parameter.create({
      data: {
        key: p.key,
        value: p.value as object,
        validFrom: from,
        validTo: later?.validFrom ?? null,
        source: p.source,
        confirmed: p.confirmed,
        note: p.note,
      },
    });
    await tx.auditLog.create({ data: { action: "param.version", detail: `${p.key} à partir du ${p.validFrom}` } });
  });
}

export async function paramHistory(key: ParamKey) {
  const rows = await db.parameter.findMany({ where: { key }, orderBy: { validFrom: "desc" } });
  return rows.map(toParam);
}

export async function loadBonuses() {
  return db.bonus.findMany({ orderBy: { date: "desc" } });
}

/** Enregistre une prime : la prime elle-même et son entrée d'espèces, dans la poche des primes. */
export async function recordBonus(date: string, amountCents: number, label?: string): Promise<string> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new InputError("date invalide");
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0) throw new InputError("montant invalide");
  const bonus = await db.$transaction(async (tx) => {
    const b = await tx.bonus.create({ data: { date: fromIsoDate(date), amountCents: big(amountCents), label } });
    await tx.cashMovement.create({ data: { date: fromIsoDate(date), kind: "bonus", amountCents: big(amountCents), bonusId: b.id, label: label ?? "Prime" } });
    await tx.auditLog.create({ data: { action: "bonus.create", detail: `${amountCents} le ${date}` } });
    return b;
  });
  return bonus.id;
}

/** Supprime une prime tant qu'aucun ordre n'y est rattaché. */
export async function deleteBonus(id: string): Promise<void> {
  if ((await db.order.count({ where: { bonusId: id } })) > 0) throw new InputError("des ordres sont rattachés à cette prime : supprime-les d'abord");
  await db.$transaction([db.bonus.delete({ where: { id } }), db.auditLog.create({ data: { action: "bonus.delete", detail: id } })]);
}

export async function saveBonusDossier(id: string, dossier: string): Promise<void> {
  await db.bonus.update({ where: { id }, data: { dossier } });
}

export async function saveBonusAnswer(id: string, answer: string, plan: object): Promise<void> {
  await db.$transaction([
    db.bonus.update({ where: { id }, data: { answer, plan } }),
    db.auditLog.create({ data: { action: "bonus.answer", detail: id } }),
  ]);
}
