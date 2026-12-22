# Traductions : quêtes réseaux sociaux (preuve) et vidéos à récompense
import json, re
K = ["1. Ouvrez la page et abonnez-vous. 2. Faites une capture d’écran montrant « Abonné » ou « Suivi ». 3. Envoyez-la ici.",
 "Capture envoyée ✓ Nous vérifions votre abonnement, vos pièces arrivent après validation.", "Capture refusée", "Déjà vue aujourd’hui ✓",
 "En vérification…", "Envoyer la capture", "Envoyez une capture de votre abonnement pour recevoir ces pièces.", "Ouvrir", "Pièces reçues ✓",
 "Regarder nos vidéos : gagnez des pièces", "Regardez la vidéo jusqu’au bout pour recevoir les pièces.",
 "Regardez une vidéo jusqu’au bout pour recevoir ses pièces · {n} vidéo(s) restante(s) aujourd’hui", "Validation…", "Voir sur nos réseaux",
 "Votre capture est déjà en cours de vérification.", "Vous avez déjà regardé cette vidéo aujourd’hui.",
 "Vous avez regardé le maximum de vidéos aujourd’hui. Revenez demain !", "Vous pouvez en renvoyer une.", "{s} s pour gagner +{n} ●"]
T = {
'en': ["1. Open the page and follow us. 2. Take a screenshot showing “Following”. 3. Send it here.",
 "Screenshot sent ✓ We’re checking your follow; your coins arrive once approved.", "Screenshot rejected", "Already watched today ✓",
 "Being checked…", "Send screenshot", "Send a screenshot of your follow to receive these coins.", "Open", "Coins received ✓",
 "Watch our videos: earn coins", "Watch the video to the end to receive the coins.",
 "Watch a video to the end to receive its coins · {n} video(s) left today", "Checking…", "See it on our socials",
 "Your screenshot is already being checked.", "You already watched this video today.",
 "You’ve watched the maximum number of videos today. Come back tomorrow!", "You can send another one.", "{s} s to earn +{n} ●"],
'es': ["1. Abre la página y síguenos. 2. Haz una captura que muestre «Siguiendo». 3. Envíala aquí.",
 "Captura enviada ✓ Verificamos tu suscripción; tus monedas llegan tras la validación.", "Captura rechazada", "Ya vista hoy ✓",
 "En verificación…", "Enviar la captura", "Envía una captura de tu suscripción para recibir estas monedas.", "Abrir", "Monedas recibidas ✓",
 "Mira nuestros vídeos: gana monedas", "Mira el vídeo hasta el final para recibir las monedas.",
 "Mira un vídeo hasta el final para recibir sus monedas · {n} vídeo(s) restante(s) hoy", "Validando…", "Ver en nuestras redes",
 "Tu captura ya se está verificando.", "Ya viste este vídeo hoy.", "Has visto el máximo de vídeos hoy. ¡Vuelve mañana!",
 "Puedes enviar otra.", "{s} s para ganar +{n} ●"],
'ar': ["1. افتح الصفحة وتابِعنا. 2. التقط لقطة شاشة تُظهر «متابَع». 3. أرسلها هنا.",
 "تم إرسال اللقطة ✓ نتحقق من متابعتك، وتصلك العملات بعد الموافقة.", "تم رفض اللقطة", "شوهد اليوم ✓",
 "قيد التحقق…", "إرسال اللقطة", "أرسل لقطة شاشة لمتابعتك لتحصل على هذه العملات.", "فتح", "تم استلام العملات ✓",
 "شاهد فيديوهاتنا واربح عملات", "شاهد الفيديو حتى النهاية لتحصل على العملات.",
 "شاهد فيديو حتى النهاية لتحصل على عملاته · {n} فيديو متبقٍّ اليوم", "جارٍ التحقق…", "شاهده على شبكاتنا",
 "لقطتك قيد التحقق بالفعل.", "لقد شاهدت هذا الفيديو اليوم بالفعل.", "شاهدت الحد الأقصى من الفيديوهات اليوم. عُد غدًا!",
 "يمكنك إرسال لقطة أخرى.", "{s} ث لربح +{n} ●"],
'zh': ["1. 打开页面并关注我们。2. 截图显示“已关注”。3. 在此发送。",
 "截图已发送 ✓ 我们正在核实你的关注，通过后发放金币。", "截图被拒绝", "今天已观看 ✓",
 "审核中…", "发送截图", "发送关注截图即可获得这些金币。", "打开", "已获得金币 ✓",
 "观看我们的视频：赚金币", "完整观看视频即可获得金币。",
 "完整观看一个视频即可获得金币 · 今天还剩 {n} 个视频", "验证中…", "在我们的社交平台查看",
 "你的截图正在审核中。", "你今天已经看过这个视频了。", "你今天观看的视频已达上限。明天再来吧！",
 "你可以重新发送一张。", "{s} 秒后获得 +{n} ●"],
'ko': ["1. 페이지를 열고 팔로우하세요. 2. 「팔로잉」이 보이게 화면을 캡처하세요. 3. 여기에 보내세요.",
 "캡처 전송 완료 ✓ 팔로우를 확인 중이며, 승인 후 코인이 지급됩니다.", "캡처 거절됨", "오늘 이미 시청 ✓",
 "확인 중…", "캡처 보내기", "팔로우 캡처를 보내면 이 코인을 받을 수 있습니다.", "열기", "코인 지급 완료 ✓",
 "영상 보고 코인 받기", "코인을 받으려면 영상을 끝까지 보세요.",
 "영상을 끝까지 보면 코인 지급 · 오늘 남은 영상 {n}개", "확인 중…", "SNS에서 보기",
 "캡처를 이미 확인하고 있습니다.", "오늘 이미 이 영상을 봤습니다.", "오늘 볼 수 있는 영상을 모두 봤습니다. 내일 다시 오세요!",
 "다시 보낼 수 있습니다.", "{s}초 후 +{n} ● 획득"],
'ja': ["1. ページを開いてフォロー。2. 「フォロー中」が写ったスクショを撮る。3. ここから送信。",
 "スクショを送信しました ✓ フォローを確認中です。承認後にコインが届きます。", "スクショが却下されました", "今日は視聴済み ✓",
 "確認中…", "スクショを送る", "フォローのスクショを送るとコインがもらえます。", "開く", "コインを受け取りました ✓",
 "動画を見てコインをゲット", "コインをもらうには動画を最後まで見てください。",
 "動画を最後まで見るとコインがもらえます · 今日はあと{n}本", "確認中…", "SNSで見る",
 "スクショはすでに確認中です。", "この動画は今日すでに見ました。", "今日見られる動画の上限に達しました。また明日！",
 "もう一度送れます。", "あと{s}秒で +{n} ●"],
}
for lang, arr in T.items():
    assert len(arr) == len(K), lang
    p = f'src/lib/{lang}.ts'; s = open(p, encoding='utf-8').read()
    have = set(re.findall(r'^\s*"((?:[^"\\]|\\.)*)"\s*:', s, re.M))
    add = ''.join(f'  {json.dumps(k, ensure_ascii=False)}: {json.dumps(v, ensure_ascii=False)},\n' for k, v in zip(K, arr) if k not in have)
    i = s.rstrip().rfind('};'); open(p, 'w', encoding='utf-8').write(s[:i] + add + s[i:])
