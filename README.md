# Drama Flow

Plateforme de séries courtes (dramas) : application membre (PWA) et espace super administrateur.
React + Vite côté interface, Supabase (Postgres, Auth, Edge Functions, Storage) côté serveur, Bunny Stream pour la vidéo,
Maketou pour le paiement. Méthode de construction : la même que Marketflow (IA + connecteur Supabase + GitHub + hébergeur relié à GitHub).

## Mise en route

1. **Supabase** : créer le projet, puis appliquer dans l’ordre `supabase/migrations/0001` à `0006`
   (remplacer `<PROJECT_REF>` et `<CRON_SECRET>` dans `0005_cron.sql`), puis `supabase/seed.sql`.
2. **Super administrateur** : dans `seed.sql`, mettre votre e-mail dans `super_admin_email`. Créer ensuite un compte membre
   avec ce même e-mail depuis l’application, le confirmer, puis ouvrir `/admin` en étant connecté.
   Sans session sur ce compte, `/admin` renvoie vers la connexion ; avec un autre compte, la page est introuvable.
3. **Authentification** : activer la connexion par e-mail (code à usage unique) ; le SMS est optionnel (fournisseur requis).
4. **Bunny Stream** : créer une bibliothèque vidéo, activer « Token Authentication » sur la zone CDN, noter
   `BUNNY_LIBRARY_ID`, `BUNNY_API_KEY`, `VIDEO_CDN_HOST`, `VIDEO_TOKEN_KEY`.
5. **Secrets des fonctions** : `supabase secrets set APP_URL=… BUNNY_LIBRARY_ID=… BUNNY_API_KEY=… VIDEO_CDN_HOST=…
   VIDEO_TOKEN_KEY=… GAME_POSTBACK_SECRET=… CRON_SECRET=… MAKETOU_API_URL=… MAKETOU_API_KEY=… MAKETOU_WEBHOOK_SECRET=…`
6. **Fonctions** : `supabase functions deploy` (voir `.github/workflows/deploy.yml` pour les options `--no-verify-jwt`).
7. **Front** : copier `.env.example` en `.env`, `npm install`, `npm run dev`. En production, relier le dépôt GitHub à
   l’hébergeur (build `npm run build`, dossier `dist`).

## Dernière étape : le paiement

Tout le parcours d’achat est en place (commande, prix calculé par la base, activation idempotente, rattrapage, bouton
« Restaurer », confirmation en temps réel). Il reste uniquement à compléter `supabase/functions/_shared/maketou.ts`
(URL de l’API, noms des champs, en-tête de signature du webhook) selon la documentation Maketou.

## Tests

Le dossier `tests/` contient 81 scénarios SQL (déblocages, limites quotidiennes, connexion quotidienne, quêtes,
paiements, parrainage, jeux, cartes cadeaux, suspension, accès admin, statistiques) exécutables sur un Postgres 16 local
avec une imitation minimale de Supabase (`tests/supabase_stub.sql`). Ils ne sont pas nécessaires en production.
