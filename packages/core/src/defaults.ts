/**
 * Jeu de paramètres et d'instruments initial (graines de la base de données).
 *
 * Ce ne sont PAS des constantes de la logique : ces valeurs sont chargées en base comme
 * première version datée, avec leur source, et se modifient dans l'application.
 * Tout ce qui n'a pas été vérifié par l'utilisateur porte `confirmed: false`.
 */
import type { DatedParam } from "./params";
import type { Instrument } from "./portfolio";

const CHECKED = "2026-12-05";

export const DEFAULT_PARAMS: DatedParam[] = [
  {
    key: "fees.schedule",
    validFrom: "2026-01-01",
    validTo: null,
    confirmed: false,
    source:
      "FranceTransactions (août 2025) et Idéal Investisseur (juin 2026) ; capture de comparateur envoyée le 05/12/2026 ; plafond légal : AMF, loi Pacte, en vigueur depuis le 01/07/2020",
    note:
      "Tranche basse incertaine (la capture indique 1,80 € pour 1 000 €). À remplacer par la grille de la caisse régionale. Plafond légal de 0,5 % sur les ordres en ligne : à vérifier sur le premier avis d'opéré.",
    value: {
      name: "Invest Store Intégral",
      tiers: [
        { upToCents: 110_000, rateBp: 0, fixedCents: 0, minCents: 99 },
        { upToCents: null, rateBp: 9, fixedCents: 0, minCents: 99 },
      ],
      legalCapBp: 50,
      subscriptionCentsPerYear: 10_140,
      subscriptionWaiverMinOrders: 24,
      custodyBpPerYear: 0,
      custodyPerLineCentsPerYear: 0,
    },
  },
  {
    key: "rules.portfolio",
    validFrom: "2026-12-01",
    validTo: null,
    confirmed: true,
    source: "Cahier des charges de Julien, 05/12/2026",
    value: {
      maxWeightPerStockBp: 800,
      maxStocksTotalBp: 3_000,
      maxSectorInStocksBp: 4_000,
      sameSectorAllowedFromLines: 4,
      maxOrdersPerMonth: 2,
      feeThresholdBp: 100,
      limitMarginBp: 50,
      affordabilityHorizonMonths: 3,
    },
  },
  {
    key: "plan.settings",
    validFrom: "2026-12-01",
    validTo: null,
    confirmed: false,
    source: "Cahier des charges de Julien, 05/12/2026 ; répartition validée par Julien le 05/12/2026 (document « Stratégie du PEA »)",
    note:
      "Répartition validée : WPEA 120 € par mois, PAEEM 10 % du PEA, six actions à 5 % chacune. Reste à confirmer : la date d'ouverture exacte du PEA.",
    value: {
      openingDate: "2026-12-01",
      monthlyContributionCents: 20_000,
      investDayOfMonth: 20,
      coreTargetCents: 12_000,
      coreTargetMinCents: 10_000,
      coreTargetMaxCents: 16_000,
      coreIsin: "IE0002XZSHO1",
      selectionMode: "targets",
      // Ordre d'achat prévu ; sert aussi à départager deux lignes à écart égal.
      rotation: [
        "FR0014003TT8", // Dassault Systèmes
        "FR0000120271", // TotalEnergies
        "FR0000120578", // Sanofi
        "FR0000125486", // Vinci
        "NL0000226223", // STMicroelectronics
        "FR0000121972", // Schneider Electric
      ],
      targetWeightsInStocksBp: {},
      secondOrderTargetsBp: {
        FR0013412020: 1_000, // Amundi PEA Emergent (PAEEM)
        FR0014003TT8: 500,
        FR0000120271: 500,
        FR0000120578: 500,
        FR0000125486: 500,
        NL0000226223: 500,
        FR0000121972: 500,
      },
      secondOrderFallback: "core",
      allowedMarkets: ["XPAR", "XAMS", "XBRU", "XLIS"],
    },
  },
  {
    key: "market.hours",
    validFrom: "2026-12-01",
    validTo: null,
    confirmed: false,
    source: "Euronext, horaires de négociation et calendrier des jours fériés (à vérifier chaque année)",
    note: "Séances écourtées des 24 et 31 décembre non modélisées.",
    value: {
      timeZone: "Europe/Paris",
      open: "09:00",
      close: "17:30",
      holidays: ["2026-12-25", "2027-01-01", "2027-03-26", "2027-03-29"],
    },
  },
  {
    key: "data.settings",
    validFrom: "2026-12-01",
    validTo: null,
    confirmed: true,
    source: "Offre gratuite EODHD (20 appels par jour), relevée le 05/12/2026 ; seuil d'alerte du cahier des charges",
    value: { quotesDailyCallLimit: 20, closeFetchTime: "17:45", sheetSendTime: "07:30", dailyMoveAlertBp: 500 },
  },
  {
    key: "bonus.settings",
    validFrom: "2026-12-01",
    validTo: null,
    confirmed: true,
    source: "Choix de Julien du 05/12/2026 : primes quadrimestrielles entièrement en actions, règles mensuelles levées pour ces achats",
    note: "Jusqu'à 5 ordres par prime ; ordres d'au moins 300 € pour que les frais restent sous 0,35 %.",
    value: {
      maxOrders: 5,
      candidates: [
        "FR0014003TT8", // Dassault Systèmes
        "FR0000120271", // TotalEnergies
        "FR0000120578", // Sanofi
        "FR0000125486", // Vinci
        "NL0000226223", // STMicroelectronics
        "FR0000121972", // Schneider Electric
        "NL0010273215", // ASML
        "NL0010832176", // argenx
        "NL0012866412", // BE Semiconductor Industries
        "FR0000120073", // Air Liquide
        "FR0010307819", // Legrand
        "FR0013280286", // bioMérieux
      ],
      minOrderCents: 30_000,
      infoMaxWeightPerStockBp: 800,
      infoMaxStocksTotalBp: 3_000,
    },
  },
  {
    key: "tax.pea",
    validFrom: "2026-01-01",
    validTo: null,
    confirmed: true,
    source:
      "Prélèvements sociaux 18,6 % depuis janvier 2026 (hausse de la CSG à 10,6 %), Meilleurtaux 02/2026 ; IR 12,8 % avant 5 ans ; plafond 150 000 €",
    value: {
      incomeTaxBeforeLockBp: 1_280,
      socialLevyBp: 1_860,
      lockYears: 5,
      contributionCapCents: 15_000_000,
    },
  },
];

function etf(isin: string, ticker: string, name: string, mic = "XPAR"): Instrument {
  return {
    isin,
    ticker,
    name,
    kind: "etf",
    mic,
    currency: "EUR",
    tickE4: 10,
    pea: { eligible: true, source: "Mention d'éligibilité PEA de l'émetteur, à vérifier dans le DIC", checkedAt: CHECKED },
  };
}

function stock(isin: string, ticker: string, name: string, sector: string, country: string, mic = "XPAR"): Instrument {
  return {
    isin,
    ticker,
    name,
    kind: "stock",
    mic,
    currency: "EUR",
    sector,
    country,
    tickE4: 100,
    pea: {
      eligible: true,
      source: `Siège dans l'UE (${country}), société soumise à l'impôt sur les sociétés ; à confirmer à l'ajout`,
      checkedAt: CHECKED,
    },
  };
}

export const DEFAULT_INSTRUMENTS: Instrument[] = [
  etf("FR001400U5Q4", "DCAM", "Amundi PEA Monde (MSCI World)"),
  etf("IE0002XZSHO1", "WPEA", "iShares MSCI World Swap PEA"),
  etf("LU1681043599", "CW8", "Amundi MSCI World"),
  etf("FR0013412020", "PAEEM", "Amundi PEA Emergent"),
  stock("FR0000120271", "TTE", "TotalEnergies", "Énergie", "FR"),
  stock("FR0000120578", "SAN", "Sanofi", "Santé", "FR"),
  stock("FR0000120073", "AI", "Air Liquide", "Matériaux", "FR"),
  stock("FR0000121972", "SU", "Schneider Electric", "Industrie", "FR"),
  stock("NL0010273215", "ASML", "ASML Holding", "Technologie", "NL", "XAMS"),
  stock("DE0007164600", "SAP", "SAP", "Technologie", "DE", "XETR"),
  stock("FR0000121014", "MC", "LVMH", "Consommation discrétionnaire", "FR"),
  stock("FR0000120321", "OR", "L'Oréal", "Consommation de base", "FR"),
  stock("FR0000045072", "ACA", "Crédit Agricole SA", "Finance", "FR"),
  stock("FR0000125486", "DG", "Vinci", "Industrie", "FR"),
  stock("NL0000235190", "AIR", "Airbus", "Industrie", "NL"),
  stock("FR0000073272", "SAF", "Safran", "Industrie", "FR"),
  stock("FR0014003TT8", "DSY", "Dassault Systèmes", "Technologie", "FR"),
  stock("NL0000226223", "STMPA", "STMicroelectronics", "Technologie", "NL"),
  stock("FR0010307819", "LR", "Legrand", "Industrie", "FR"),
  stock("FR0013280286", "BIM", "bioMérieux", "Santé", "FR"),
  stock("NL0010832176", "ARGX", "argenx", "Santé", "NL", "XBRU"),
  stock("NL0012866412", "BESI", "BE Semiconductor Industries", "Technologie", "NL", "XAMS"),
];
