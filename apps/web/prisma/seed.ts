/**
 * Graines : première version datée des paramètres et liste initiale des titres.
 * Un paramètre n'est créé que si sa clé n'existe pas encore en base (les versions existantes ne sont jamais touchées).
 */
import { PrismaClient } from "@prisma/client";
import { DEFAULT_INSTRUMENTS, DEFAULT_PARAMS } from "@pea/core";

const db = new PrismaClient();
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

async function main() {
  let created = 0;
  for (const p of DEFAULT_PARAMS) {
    if ((await db.parameter.count({ where: { key: p.key } })) > 0) continue;
    await db.parameter.create({
      data: { key: p.key, value: p.value as object, validFrom: d(p.validFrom), validTo: p.validTo ? d(p.validTo) : null, source: p.source, confirmed: p.confirmed, note: p.note },
    });
    created += 1;
  }
  console.log(`${created} paramètre(s) créé(s)`);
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
