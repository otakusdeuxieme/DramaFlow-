# Traductions de la section « Application Android » des Paramètres
import json, re
K = ["Elle est à jour.", "Mettre à jour ({v} · {s})",
 "Ouvrez le fichier téléchargé (notification ou dossier Téléchargements).",
 "Si Android le demande, autorisez l’installation depuis cette source, puis revenez en arrière.",
 "Si vous aviez ajouté Drama Flow à l’écran d’accueil depuis le navigateur, supprimez ce raccourci : l’application le remplace.",
 "Touchez « Installer », puis « Ouvrir ».", "Télécharger l’application ({v} · {s})",
 "Une nouvelle version de l’application est disponible ({v}).",
 "Une vraie application, indépendante du navigateur : plein écran, son automatique, épisodes enregistrés dans la galerie.",
 "✓ Vous utilisez l’application Drama Flow"]
T = {
'en': ["It is up to date.", "Update ({v} · {s})", "Open the downloaded file (notification or Downloads folder).",
 "If Android asks, allow installs from this source, then go back.",
 "If you had added Drama Flow to your home screen from the browser, remove that shortcut: the app replaces it.",
 "Tap “Install”, then “Open”.", "Download the app ({v} · {s})", "A new version of the app is available ({v}).",
 "A real app, independent of the browser: full screen, automatic sound, episodes saved to your gallery.", "✓ You are using the Drama Flow app"],
'es': ["Está actualizada.", "Actualizar ({v} · {s})", "Abre el archivo descargado (notificación o carpeta Descargas).",
 "Si Android lo pide, permite instalar desde esta fuente y vuelve atrás.",
 "Si habías añadido Drama Flow a la pantalla de inicio desde el navegador, borra ese acceso: la app lo reemplaza.",
 "Toca «Instalar» y luego «Abrir».", "Descargar la app ({v} · {s})", "Hay una nueva versión de la app ({v}).",
 "Una app de verdad, independiente del navegador: pantalla completa, sonido automático, episodios guardados en tu galería.", "✓ Estás usando la app Drama Flow"],
'ar': ["التطبيق محدَّث.", "تحديث ({v} · {s})", "افتح الملف الذي تم تنزيله (من الإشعار أو مجلد التنزيلات).",
 "إذا طلب Android ذلك، اسمح بالتثبيت من هذا المصدر ثم عُد.",
 "إذا كنت قد أضفت Drama Flow إلى الشاشة الرئيسية من المتصفح، فاحذف ذلك الاختصار: التطبيق يحل محله.",
 "اضغط «تثبيت» ثم «فتح».", "تنزيل التطبيق ({v} · {s})", "يتوفر إصدار جديد من التطبيق ({v}).",
 "تطبيق حقيقي مستقل عن المتصفح: شاشة كاملة، صوت تلقائي، وحلقات محفوظة في معرض الصور.", "✓ أنت تستخدم تطبيق Drama Flow"],
'zh': ["已是最新版本。", "更新（{v} · {s}）", "打开下载的文件（通知栏或“下载”文件夹）。",
 "如果 Android 提示，请允许从此来源安装，然后返回。",
 "如果你曾从浏览器把 Drama Flow 添加到主屏幕，请删除该快捷方式：应用会取代它。",
 "点击“安装”，然后点击“打开”。", "下载应用（{v} · {s}）", "应用有新版本（{v}）。",
 "真正的独立应用，不依赖浏览器：全屏、自动播放声音、剧集可保存到相册。", "✓ 你正在使用 Drama Flow 应用"],
'ko': ["최신 버전입니다.", "업데이트 ({v} · {s})", "다운로드한 파일을 여세요 (알림 또는 다운로드 폴더).",
 "Android가 요청하면 이 출처의 설치를 허용한 뒤 뒤로 돌아가세요.",
 "브라우저에서 Drama Flow를 홈 화면에 추가했다면 그 바로가기를 삭제하세요. 앱이 대신합니다.",
 "「설치」를 누른 뒤 「열기」를 누르세요.", "앱 다운로드 ({v} · {s})", "앱의 새 버전이 있습니다 ({v}).",
 "브라우저와 독립된 진짜 앱: 전체 화면, 자동 소리, 갤러리에 회차 저장.", "✓ Drama Flow 앱을 사용 중입니다"],
'ja': ["最新版です。", "アップデート（{v}・{s}）", "ダウンロードしたファイルを開いてください（通知またはダウンロードフォルダ）。",
 "Androidに求められたら、この提供元からのインストールを許可して戻ってください。",
 "ブラウザからDrama Flowをホーム画面に追加していた場合は、そのショートカットを削除してください。アプリが置き換えます。",
 "「インストール」、次に「開く」をタップしてください。", "アプリをダウンロード（{v}・{s}）", "アプリの新しいバージョンがあります（{v}）。",
 "ブラウザから独立した本物のアプリ：全画面、自動で音声、エピソードをギャラリーに保存。", "✓ Drama Flowアプリを使用中です"],
}
for lang, arr in T.items():
    assert len(arr) == len(K)
    p = f'src/lib/{lang}.ts'; s = open(p, encoding='utf-8').read()
    have = set(re.findall(r'^\s*"((?:[^"\\]|\\.)*)"\s*:', s, re.M))
    add = ''.join(f'  {json.dumps(k, ensure_ascii=False)}: {json.dumps(v, ensure_ascii=False)},\n' for k, v in zip(K, arr) if k not in have)
    i = s.rstrip().rfind('};'); open(p, 'w', encoding='utf-8').write(s[:i] + add + s[i:])
