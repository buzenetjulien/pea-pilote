/**
 * Paramètres datés et versionnés.
 *
 * Aucun tarif, taux ou règle n'est écrit dans la logique : tout passe par un `ParamStore`
 * qui renvoie la version en vigueur à une date donnée. Une fiche recalculée à la même date
 * avec le même jeu de paramètres donne donc exactement le même résultat.
 */
import type { Bp, Cents } from "./money";

/** Date civile ISO (AAAA-MM-JJ). */
export type IsoDate = string;

export interface DatedParam<T = unknown> {
  key: ParamKey;
  value: T;
  /** Première date d'application (incluse). */
  validFrom: IsoDate;
  /** Dernière date d'application (exclue). `null` = toujours en vigueur. */
  validTo: IsoDate | null;
  /** D'où vient la valeur : document, page web, saisie utilisateur. */
  source: string;
  /** `false` tant que l'utilisateur ne l'a pas vérifiée lui-même (ex. tarif de sa caisse). */
  confirmed: boolean;
  note?: string;
}

export interface FeeTier {
  /** Borne haute du montant de l'ordre (incluse), `null` = sans limite. */
  upToCents: Cents | null;
  rateBp: Bp;
  fixedCents: Cents;
  minCents: Cents;
}

export interface FeeSchedule {
  /** Nom de la formule, ex. « Invest Store Intégral ». */
  name: string;
  tiers: FeeTier[];
  /**
   * Plafond légal des frais de transaction sur un ordre en ligne dans un PEA, en pb du montant.
   * `null` si l'on ne veut pas l'appliquer (par exemple si la banque ne le respecte pas).
   */
  legalCapBp: Bp | null;
  subscriptionCentsPerYear: Cents;
  /** Nombre d'ordres dans l'année civile à partir duquel l'abonnement est offert. `null` = jamais offert. */
  subscriptionWaiverMinOrders: number | null;
  custodyBpPerYear: Bp;
  custodyPerLineCentsPerYear: Cents;
}

export interface PortfolioRules {
  maxWeightPerStockBp: Bp;
  maxStocksTotalBp: Bp;
  maxSectorInStocksBp: Bp;
  /** Tant que la poche compte moins de lignes que ce nombre, pas deux actions du même secteur. */
  sameSectorAllowedFromLines: number;
  maxOrdersPerMonth: number;
  /** Frais maximum en pb du montant de l'ordre. */
  feeThresholdBp: Bp;
  /** Marge ajoutée au dernier cours pour le prix limite conseillé. */
  limitMarginBp: Bp;
  /** Horizon (en mois) au-delà duquel un titre est signalé comme hors de portée de la cagnotte. */
  affordabilityHorizonMonths: number;
}

/**
 * Choix du second ordre du mois :
 * - `rotation` : la valeur suivante de la liste ;
 * - `rebalance` : l'action la plus en dessous de son poids cible dans la poche actions ;
 * - `targets` : la ligne (ETF secondaire ou action) la plus en dessous de son poids cible dans le PEA.
 */
export type SelectionMode = "rotation" | "rebalance" | "targets";

/** Que faire du second ordre quand aucune ligne cible ne passe les règles (mode `targets`). */
export type SecondOrderFallback = "core" | "none";

export interface PlanSettings {
  openingDate: IsoDate;
  monthlyContributionCents: Cents;
  investDayOfMonth: number;
  coreTargetCents: Cents;
  coreTargetMinCents: Cents;
  coreTargetMaxCents: Cents;
  coreIsin: string;
  selectionMode: SelectionMode;
  /** Liste ordonnée validée par l'utilisateur (mode rotation, et repli du mode rééquilibrage). */
  rotation: string[];
  /** Poids cibles dans la poche actions (mode rééquilibrage), en pb, par ISIN. */
  targetWeightsInStocksBp: Record<string, Bp>;
  /** Places autorisées (codes MIC). */
  allowedMarkets: string[];
  /**
   * Mode `targets` : poids cibles dans le PEA entier, en pb, par ISIN, des lignes servies par le second ordre
   * (ETF secondaires et actions). L'ETF cœur n'y figure pas : il reçoit l'ordre n°1.
   */
  secondOrderTargetsBp?: Record<string, Bp>;
  /** Mode `targets` : repli quand aucune ligne ne passe. Par défaut `none`. */
  secondOrderFallback?: SecondOrderFallback;
}

export interface TaxSettings {
  incomeTaxBeforeLockBp: Bp;
  socialLevyBp: Bp;
  lockYears: number;
  contributionCapCents: Cents;
}

export interface MarketHours {
  /** Fuseau de la place, ex. Europe/Paris. */
  timeZone: string;
  /** Ouverture « 09:00 ». */
  open: string;
  /** Clôture « 17:30 ». */
  close: string;
  /** Jours de fermeture (AAAA-MM-JJ). */
  holidays: IsoDate[];
}

export interface DataSettings {
  /** Appels quotidiens autorisés chez le fournisseur de cours (offre gratuite EODHD : 20). */
  quotesDailyCallLimit: number;
  /** Heure (Paris) de la récupération des clôtures, « 17:45 ». */
  closeFetchTime: string;
  /** Heure (Paris) d'envoi de la fiche le jour d'investissement, « 07:30 ». */
  sheetSendTime: string;
  /** Variation quotidienne déclenchant une alerte sur une ligne détenue, en pb. */
  dailyMoveAlertBp: Bp;
}

/**
 * Primes investies en actions (choix de Julien du 05/12/2026 : les règles de construction mensuelles
 * ne s'appliquent pas aux achats faits avec une prime ; restent contrôlés : éligibilité PEA, place autorisée,
 * actions entières, montant disponible et nombre d'ordres).
 */
export interface BonusSettings {
  /** Nombre maximum d'ordres pour investir une prime. */
  maxOrders: number;
  /** Titres proposés pour une prime (ISIN), en plus des lignes déjà détenues. */
  candidates: string[];
  /** Montant minimum d'un ordre de prime, pour éviter les petits ordres à frais fixes. */
  minOrderCents: Cents;
  /** Seuils d'information affichés (non bloquants) : poids d'une ligne et part des actions dans le PEA. */
  infoMaxWeightPerStockBp: Bp;
  infoMaxStocksTotalBp: Bp;
}

export interface ParamTypes {
  "fees.schedule": FeeSchedule;
  "market.hours": MarketHours;
  "data.settings": DataSettings;
  "rules.portfolio": PortfolioRules;
  "plan.settings": PlanSettings;
  "tax.pea": TaxSettings;
  "bonus.settings": BonusSettings;
}

export type ParamKey = keyof ParamTypes;

export class ParamError extends Error {}

export class ParamStore {
  private readonly params: DatedParam[];

  constructor(params: DatedParam[]) {
    for (const p of params) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(p.validFrom)) {
        throw new ParamError(`${p.key} : date de début invalide « ${p.validFrom} »`);
      }
      if (p.validTo !== null && p.validTo <= p.validFrom) {
        throw new ParamError(`${p.key} : la fin (${p.validTo}) doit suivre le début (${p.validFrom})`);
      }
    }
    this.params = [...params];
  }

  /** Version complète (valeur, source, dates) en vigueur à `date`. */
  resolve<K extends ParamKey>(key: K, date: IsoDate): DatedParam<ParamTypes[K]> {
    const candidates = this.params
      .filter((p) => p.key === key && p.validFrom <= date && (p.validTo === null || date < p.validTo))
      .sort((a, b) => (a.validFrom < b.validFrom ? 1 : a.validFrom > b.validFrom ? -1 : 0));
    const found = candidates[0];
    if (!found) throw new ParamError(`aucun paramètre « ${key} » en vigueur au ${date}`);
    return found as DatedParam<ParamTypes[K]>;
  }

  get<K extends ParamKey>(key: K, date: IsoDate): ParamTypes[K] {
    return this.resolve(key, date).value;
  }

  /** Les paramètres en vigueur à `date` qui ne sont pas encore confirmés par l'utilisateur. */
  unconfirmed(date: IsoDate): DatedParam[] {
    const keys = new Set(this.params.map((p) => p.key));
    const out: DatedParam[] = [];
    for (const key of keys) {
      try {
        const p = this.resolve(key, date);
        if (!p.confirmed) out.push(p);
      } catch {
        /* pas en vigueur à cette date */
      }
    }
    return out;
  }

  all(): readonly DatedParam[] {
    return this.params;
  }
}
