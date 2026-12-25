#!/usr/bin/env bash
# Scénario de test de l’application Android sur l’émulateur (lancé par android-test.yml)
set -u
mkdir -p out
R=out/rapport.txt
PKG=com.dramaflow.app
HOST=dramaflowbf.cc
ok() { echo "OK    $*" | tee -a "$R"; }
ko() { echo "ECHEC $*" | tee -a "$R"; }
shot() { sleep "${2:-2}"; adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS > /dev/null 2>&1; sleep 1; adb exec-out screencap -p > "out/$1.png"; }
resumed() { adb shell dumpsys activity activities | grep -m1 -E 'mResumedActivity|topResumedActivity' | tr -s ' '; }

echo "Test application Android $(date -u +%FT%TZ) · site $HOST · Android API $(adb shell getprop ro.build.version.sdk | tr -d '\r')" > "$R"
echo "      moteur WebView : $(adb shell dumpsys webviewupdate | grep -m1 -i 'Current WebView package' | tr -s ' ')" >> "$R"
adb shell settings put global window_animation_scale 0
adb logcat -c

# 1. Installation de l’ancienne version (3.0.10), puis MISE À JOUR par-dessus sans désinstaller
git fetch -q --depth=1 origin c09ce13f2f9bd510a09215c76f33c6f3e7d50c45 && git show FETCH_HEAD:public/drama-flow.apk > /tmp/ancienne.apk
if adb install /tmp/ancienne.apk >> "$R" 2>&1; then
  echo "      ancienne version installée : $(adb shell dumpsys package $PKG | grep -m1 versionName | tr -d ' ')" >> "$R"
  if adb install -r public/drama-flow.apk >> "$R" 2>&1; then ok "mise à jour par-dessus l’ancienne version (sans désinstaller)"; else ko "mise à jour refusée"; fi
else
  echo "      (ancienne version non installable sur cet Android)" >> "$R"
  if adb install -r public/drama-flow.apk >> "$R" 2>&1; then ok "installation"; else ko "installation"; exit 0; fi
fi
adb shell dumpsys package $PKG | grep -m3 -E 'versionName|versionCode|targetSdk' | sed 's/^ */      /' >> "$R"
LABEL=$(adb shell cmd package resolve-activity --brief $PKG 2>/dev/null | tail -1)
echo "      activité de lancement : $LABEL" >> "$R"

# Notifications autorisées d’avance (Android 13 et plus), comme si le membre avait touché « Autoriser »
adb shell pm grant $PKG android.permission.POST_NOTIFICATIONS > /dev/null 2>&1

# 2. Lancement : l’activité au premier plan doit être celle de Drama Flow (pas Chrome)
adb shell monkey -p $PKG -c android.intent.category.LAUNCHER 1 > /dev/null 2>&1
shot 01-lancement 25
TOP=$(resumed); echo "      premier plan : $TOP" >> "$R"
if echo "$TOP" | grep -q "$PKG/.MainActivity"; then ok "l’application s’ouvre elle-même (pas Chrome)"; else ko "premier plan inattendu"; fi
if adb shell pidof com.android.chrome > /dev/null 2>&1; then echo "      (Chrome tourne en arrière-plan, sans lien avec l’app)" >> "$R"; fi

# 2b. Notifications : activées au premier lancement (message de bienvenue), relève programmée en arrière-plan
sleep 5
adb shell dumpsys notification --noredact > out/notifications.txt 2>/dev/null
if grep -A60 "pkg=$PKG" out/notifications.txt | grep -q "Alertes activées"; then ok "notification du téléphone reçue (« Alertes activées »)"; else ko "aucune notification reçue"; fi
adb shell cmd statusbar expand-notifications; shot 01b-notification 3; adb shell cmd statusbar collapse
if adb shell dumpsys jobscheduler | grep -q "$PKG/.NotifyJob"; then ok "relève en arrière-plan programmée"; else ko "relève non programmée"; fi
if adb shell cmd jobscheduler run -f $PKG 7301 2>&1 | grep -q "Running job"; then ok "relève lancée à la demande"; else ko "relève impossible à lancer"; fi

# 3. Écran des applications récentes : nom affiché
adb shell input keyevent KEYCODE_APP_SWITCH
shot 02-recents 4
adb shell dumpsys activity recents | grep -m5 -E "realActivity|baseIntent|label" | sed 's/^ */      /' >> "$R"
adb shell input keyevent KEYCODE_HOME
adb shell monkey -p $PKG -c android.intent.category.LAUNCHER 1 > /dev/null 2>&1
sleep 4

# 4. Pages clés par lien profond (le lien du site doit s’ouvrir DANS l’application)
i=3
for p in / /recompenses /connexion /abonnement /pour-vous /faq; do
  adb shell am start -a android.intent.action.VIEW -d "https://$HOST$p" > /dev/null 2>&1
  n=$(printf '%02d' $i); name=$(echo "$p" | tr -d / ); shot "$n-page-${name:-accueil}" 12
  TOP=$(resumed)
  if echo "$TOP" | grep -q "$PKG"; then ok "lien https://$HOST$p ouvert dans l’application"; else ko "lien $p ouvert ailleurs : $TOP"; fi
  i=$((i+1))
done

# 5. Bouton retour : revient à la page précédente sans quitter
adb shell input keyevent KEYCODE_BACK
shot "$(printf '%02d' $i)-retour" 4; i=$((i+1))
if resumed | grep -q "$PKG"; then ok "bouton retour : reste dans l’application"; else ko "bouton retour a quitté l’application"; fi

# 6. Rotation puis retour en portrait : pas de rechargement ni plantage
adb shell settings put system accelerometer_rotation 0
adb shell settings put system user_rotation 1; sleep 3
adb shell settings put system user_rotation 0
shot "$(printf '%02d' $i)-apres-rotation" 4; i=$((i+1))

# 6b. Écrans embarqués dans l’application, puis ouverture SANS internet
if unzip -l public/drama-flow.apk | grep -q 'assets/public/index.html'; then ok "écrans embarqués dans l’application (Capacitor)"; else ko "écrans non embarqués"; fi
adb shell svc wifi disable; adb shell svc data disable; adb shell cmd connectivity airplane-mode enable > /dev/null 2>&1; sleep 4
adb shell am force-stop $PKG
adb shell monkey -p $PKG -c android.intent.category.LAUNCHER 1 > /dev/null 2>&1
shot "$(printf '%02d' $i)-sans-internet" 15; i=$((i+1))
adb shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1; adb pull /sdcard/ui.xml out/ui-sans-internet.xml > /dev/null 2>&1
if resumed | grep -q "$PKG" && grep -qiE "Drama|connexion|Accueil" out/ui-sans-internet.xml 2>/dev/null; then ok "sans internet : l’application s’ouvre et affiche ses écrans"; else ko "sans internet : écran vide ou fermé"; fi
adb shell cmd connectivity airplane-mode disable > /dev/null 2>&1; adb shell svc wifi enable; adb shell svc data enable; sleep 15

# 6c. Pont natif (DFAndroid) disponible dès le chargement : la page Paramètres affiche la version installée
adb shell am start -a android.intent.action.VIEW -d "https://$HOST/parametres" > /dev/null 2>&1
shot "$(printf '%02d' $i)-parametres" 12; i=$((i+1))
adb shell uiautomator dump /sdcard/ui2.xml > /dev/null 2>&1; adb pull /sdcard/ui2.xml out/ui-parametres.xml > /dev/null 2>&1
VER=$(adb shell dumpsys package $PKG | grep -m1 versionName | sed 's/.*versionName=//' | tr -d '\r ')
if grep -q "($VER)" out/ui-parametres.xml 2>/dev/null; then ok "pont natif actif : version $VER affichée dans Paramètres"
else ko "pont natif absent : la version $VER n’apparaît pas dans Paramètres"; fi

# 7. Plantages et erreurs JavaScript
adb logcat -d > out/logcat.txt
if grep -q "FATAL EXCEPTION" out/logcat.txt; then ko "plantage détecté (voir logcat.txt)"; grep -A20 "FATAL EXCEPTION" out/logcat.txt | head -40 >> "$R"; else ok "aucun plantage"; fi
grep -E "CONSOLE|Uncaught|chromium.*ERROR" out/logcat.txt | grep -iE "error|uncaught" | head -20 > out/erreurs-js.txt
N=$(wc -l < out/erreurs-js.txt)
if [ "$N" -eq 0 ]; then ok "aucune erreur JavaScript"; else echo "INFO  $N message(s) d’erreur JavaScript (voir erreurs-js.txt)" | tee -a "$R"; fi
if adb shell pidof $PKG > /dev/null; then ok "l’application tourne toujours à la fin du test"; else ko "l’application s’est fermée"; fi
echo "FIN" >> "$R"
