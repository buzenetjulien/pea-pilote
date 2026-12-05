# pea-pilote

Application personnelle de pilotage d'un PEA : chaque mois, elle calcule la **fiche d'ordre** (ETF cœur + un second ordre), l'envoie par e-mail et en notification, et suit les ordres réellement passés. Elle ne passe jamais d'ordre.

## Stratégie par défaut (validée le 5 décembre 2026)

- **Ordre n°1** : 120 € sur l'ETF Monde iShares MSCI World Swap PEA (WPEA).
- **Ordre n°2** (mode « cibles ») : la ligne la plus en retard sur son poids cible dans le PEA, parmi celles que les règles autorisent : ETF émergents Amundi PEA Emergent (PAEEM) à 10 %, et six actions à 5 % chacune (Dassault Systèmes, TotalEnergies, Sanofi, Vinci, STMicroelectronics, Schneider Electric).
  - Si une action n'est bloquée que par le montant et devient achetable dans l'horizon fixé (3 mois), la cagnotte est épargnée pour elle ; une seule part de WPEA est alors achetée si sauter le second ordre faisait perdre l'exonération d'abonnement.
  - Si aucune ligne ne passe, la cagnotte complète WPEA (`secondOrderFallback: "core"`).
- Les modes `rotation` et `rebalance` restent disponibles dans *Paramètres > Plan*.

## Primes (poche à part)

Les primes (tous les 4 mois, montant variable) forment une **poche séparée** : la fiche mensuelle ne voit ni les primes, ni les actions achetées avec, ni leurs espèces. Seul le compte des ordres de l'année reste commun, puisque la banque compte tous les ordres pour l'exonération d'abonnement.

1. Onglet *Primes* : saisir la date et le montant.
2. L'application liste les titres possibles (paramètre `bonus.settings`) avec le coût d'une action et la quantité achetable, puis prépare un **dossier** à coller dans Claude.
3. Claude choisit selon l'actualité et répond avec un bloc JSON ; on colle la réponse, l'application la vérifie : éligibilité PEA, actions entières, montant disponible, 5 ordres au plus, 300 € minimum par ordre. Les règles mensuelles (8 % par ligne, 30 % d'actions) sont levées pour les primes et seulement signalées.
4. Les ordres passés se saisissent dans *Ordres* avec la poche « Prime du … ».

Conception gratuite : aucun coût récurrent (offres gratuites de Vercel, Supabase, Resend, EODHD et de la BCE).

> Informations à but pédagogique, pas un conseil en investissement personnalisé.

## Organisation

| Dossier | Rôle |
| --- | --- |
| `packages/core` | Toute la logique financière, pure et testée : montants en centimes, frais, parts entières, cagnotte, règles de construction, fiche mensuelle, fiscalité, calendrier, CSV. Aucun accès réseau ni base. |
| `packages/data` | Connecteurs de données gratuits : EODHD (cours), BCE (EUR/USD), heures d'Euronext. |
| `apps/web` | Application Next.js (PWA) : connexion avec double authentification, accueil, fiche, ordres, paramètres, tâches planifiées. |
| `supabase/cron.sql` | Planification des tâches dans Supabase Cron. |

Règles de conception :

- **Aucun flottant** pour l'argent : centimes (entiers), cours en dix-millièmes d'euro, taux en points de base (1 % = 100).
- **Rien en dur** : tarifs, taux, plafonds, règles et horaires sont des paramètres **datés et sourcés**, versionnés en base. Une fiche recalculée à la même date donne le même résultat. Les valeurs initiales sont dans `packages/core/src/defaults.ts` (graines) ; celles marquées « à confirmer » doivent être vérifiées.
- **Explicable** : chaque fiche garde la trace du raisonnement du moteur.

## Installation

Prérequis : Node 22, pnpm 10, un compte GitHub, Supabase, Vercel, Resend et EODHD (tous gratuits).

1. **Supabase** : crée un projet (région Francfort ou Paris).
   - *Authentication > Providers* : laisse « Email » actif et **désactive les inscriptions** (*Allow new users to sign up*).
   - *Authentication > Users* : crée ton utilisateur (e-mail + mot de passe).
   - *Authentication > Multi-Factor* : active TOTP.
2. **Variables** : copie `apps/web/.env.example` en `apps/web/.env` et remplis-le.
3. **Base** — sans rien installer : ajoute le secret `DIRECT_URL` dans *GitHub > Settings > Secrets and variables > Actions*, puis lance le workflow *Initialiser ou mettre à jour la base* (onglet *Actions*). En local :
   ```bash
   pnpm install
   pnpm --filter @pea/web db:migrate     # crée les tables
   pnpm --filter @pea/web db:seed        # paramètres datés et titres initiaux
   ```
4. **Lancer en local** : `pnpm --filter @pea/web dev`, puis http://localhost:3000. Au premier passage, scanne le QR code de double authentification.
5. **Déployer sur Vercel** : importe le dépôt, *Root Directory* = `apps/web`, ajoute les mêmes variables d'environnement.
6. **Tâches planifiées** : dans l'éditeur SQL de Supabase, enregistre le secret (`select vault.create_secret('<CRON_SECRET>', 'cron_secret');`), puis exécute `supabase/cron.sql` après y avoir remplacé `<APP_URL>`.
7. **Sauvegarde** : ajoute le secret `DIRECT_URL` dans *GitHub > Settings > Secrets > Actions* ; le workflow `Sauvegarde hebdomadaire` produit un fichier `pg_dump` conservé 90 jours.

## Tests

```bash
pnpm test        # tous les paquets ; les tests d'intégration de apps/web demandent DATABASE_URL
pnpm typecheck
```

`packages/core` contient des tests unitaires et des tests de propriétés (fast-check) : sur des centaines de trajectoires de cours aléatoires sur 36 mois, jamais de fraction, jamais d'espèces négatives, jamais de règle violée, montants conservés au centime.

## Tâches planifiées

| Tâche | Quand (heure de Paris, hiver) | Rôle |
| --- | --- | --- |
| `sheet` | chaque jour 7 h 30 | Génère et envoie la fiche le jour d'investissement (le 20, ou le jour de bourse suivant). |
| `fx` | jours ouvrés 17 h | EUR/USD de référence de la BCE. |
| `quotes` | jours ouvrés 17 h 45 | Clôtures des titres suivis, dans la limite du quota gratuit (20 appels par jour). |
| `alerts` | jours ouvrés 18 h 15 | Variation de plus de 5 % sur une ligne détenue, concentration, éligibilité PEA. |

## Limites connues (conception gratuite)

- Cours mis à jour une fois par jour (clôture), pas en séance.
- Pas de données fondamentales ni de consensus automatiques ; module d'analyse par copier-coller avec Claude (phase 3).
- Import de relevé Invest Store : format à définir à partir d'un relevé réel ; l'import CSV générique fonctionne.
