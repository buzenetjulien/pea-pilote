/**
 * Graines : première version datée des paramètres et liste initiale des titres.
 * Sans effet si la base contient déjà des paramètres.
 */
import { PrismaClient } from "@prisma/client";
import { DEFAULT_INSTRUMENTS, DEFAULT_PARAMS } from "@pea/core";

const db = new PrismaClient();
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

async function main() {
  if ((await db.parameter.count()) === 0) {
    for (const p of DEFAULT_PARAMS) {
      await db.parameter.create({
        data: { key: p.key, value: p.value as object, validFrom: d(p.validFrom), validTo: p.validTo ? d(p.validTo) : null, source: p.source, confirmed: p.confirmed, note: p.note },
      });
    }
    console.log(`${DEFAULT_PARAMS.length} paramètres créés`);
  }
  for (const i of DEFAULT_INSTRUMENTS) {
    await db.instrument.upsert({
      where: { isin: i.isin },
      create: {
        isin: i.isin, ticker: i.ticker, name: i.name, kind: i.kind, mic: i.mic, currency: i.currency, sector: i.sector, country: i.country,
        tickE4: i.tickE4, peaEligible: i.pea.eligible, peaSource: i.pea.source, peaCheckedAt: d(i.pea.checkedAt),
      },
      update: {},
    });
  }
  console.log(`${DEFAULT_INSTRUMENTS.length} titres présents`);
}

main().finally(() => db.$disconnect());
