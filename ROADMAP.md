# Dramaflow — feuille de route

## Application Android (Capacitor)
- [x] Projet Capacitor dans `android/` : identifiant **com.dramaflow.app** (définitif), nom « Dramaflow »
- [x] Écrans embarqués dans l’application (`npx cap sync android`), même projet Supabase que le site
- [x] Plugins : app (retour Android, liens), splash-screen, status-bar, preferences (session), network (hors ligne)
- [x] Clé de signature unique (alias `dramaflow`) : conservée côté serveur, jamais recréée ; sauvegarde dans Admin › Paramètres
- [x] `dramaflow-keystore.yml` : vérifie la clé existante (ne la recrée jamais)
- [x] `dramaflow-android.yml` : APK + AAB signés `dramaflow-v{versionCode}`, versionCode toujours croissant, Release GitHub, APK sur le site
- [x] Vise Android 16 (API 36), exigé par Google Play
- [x] Tests automatiques sur Android 11, 14 et 16 : installation, mise à jour par-dessus l’ancienne version, liens, retour, hors ligne
- [x] Notifications du site dans l’application, même fermée (`NotifyJob`, relève toutes les 15 min environ, sans Firebase)
- [ ] Alertes instantanées dans l’application : demande un compte Firebase (gratuit)
- [ ] Choisir le paiement pour Google Play : a) l’app ne vend rien (paiement sur le site) ou b) Google Play Billing
- [ ] Google Play : compte développeur, fiche (confidentialité, suppression de compte, sécurité des données), test fermé 12 testeurs minimum pendant 14 jours
- [ ] Message « nouvelle version » via l’API de mise à jour intégrée de Google Play (après la mise en ligne sur Play)

## Site
- [x] VIP : seuls les épisodes et films regardés en entier (95 % minimum) restent acquis après l’abonnement
- [x] Liens Bunny signés automatiquement dès que la protection est activée
- [ ] Activer la protection par jeton chez Bunny et enregistrer `VIDEO_TOKEN_KEY` dans Supabase
- [ ] Rendre le dépôt GitHub privé, puis vérifier Hostinger et la fabrication de l’application
