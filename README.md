# pea-pilote

Application personnelle de pilotage d'un PEA : chaque mois, elle calcule la **fiche d'ordre** (ETF cœur + éventuellement une action), l'envoie par e-mail et en notification, et suit les ordres réellement passés. Elle ne passe jamais d'ordre.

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
3. **Base** :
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
