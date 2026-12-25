import { Link } from 'react-router-dom';
import { useConfig, useProducts } from '../hooks/useConfig';
import {priceNow } from '../lib/format';
import { useLang } from '../lib/i18n';
import { useAuth } from '../hooks/useAuth';
import { feedbackMail, supportMail } from '../lib/contact';
import { money, useCurrency } from '../lib/currency';

type QA = { q: string; a: string[] };

/** Aide : fonctionnement de Drama Flow, pièces, quêtes, VIP (chiffres lus dans la configuration). */
export default function Faq() {
  const { lang, t } = useLang();
  useCurrency();
  const { profile } = useAuth();
  const c = useConfig();
  const products = useProducts();
  const price = (sku: string) => {
    const p = products.find((x) => x.sku === sku);
    return p ? money(priceNow(p)) : '—';
  };
  const n = {
    guest: c?.guest_coins ?? 35, signup: c?.signup_bonus ?? 100, welcome: c?.welcome_bonus ?? 135,
    checkin: (c?.checkin_rewards ?? []).join(', '), days: c?.checkin_rewards?.length ?? 10, reset: c?.checkin_reset_hours ?? 48,
    adCoins: c?.ad_reward_coins ?? 60, adLimit: c?.ad_reward_limit ?? 2, adSec: c?.ad_reward_min_seconds ?? 60,
    unlockAds: c?.ad_unlock_ads ?? 2, unlockLimit: c?.ad_unlock_limit ?? 2, invite: c?.invite_reward ?? 50,
  };

  const FR: { title: string; items: QA[] }[] = [
    { title: 'Bien démarrer', items: [
      { q: 'Qu’est-ce que Drama Flow ?', a: ['Une application de séries courtes au format vertical : des épisodes de quelques minutes, de nouveaux épisodes chaque jour, en français et bientôt en anglais.'] },
      { q: 'Faut-il un compte pour regarder ?', a: ['Non. Les premiers épisodes de chaque série sont gratuits, même sans compte.', 'Pour débloquer la suite, gagner des pièces, remplir les quêtes, suivre des séries et retrouver votre historique, créez un compte gratuit avec votre e-mail et un mot de passe.'] },
      { q: 'Combien de pièces au départ ?', a: [`Tout le monde commence avec ${n.guest} pièces. La création du compte en ajoute ${n.signup} : vous démarrez donc avec ${n.welcome} pièces.`] },
      { q: 'Est-ce que je reste connecté ?', a: ['Oui. Vous vous connectez une seule fois ; le compte reste ouvert sur l’appareil jusqu’à ce que vous vous déconnectiez dans Paramètres.'] },
    ] },
    { title: 'Regarder les épisodes', items: [
      { q: 'Comment débloquer un épisode ?', a: [
        `Avec des publicités : regardez ${n.unlockAds} publicités et l’épisode se débloque tout seul. Possible pour ${n.unlockLimit} épisodes par jour.`,
        'Avec vos pièces : 1 épisode = 60 pièces en général (le prix s’affiche avant de payer). Un épisode débloqué le reste pour toujours.',
        'Avec l’abonnement VIP : tous les épisodes sont ouverts, sans publicité.'] },
      { q: 'Pourquoi certains épisodes affichent « VIP » ?', a: ['Certaines séries ou avant-premières sont réservées aux abonnés VIP. Elles ne se débloquent ni avec des pièces ni avec des publicités.'] },
      { q: 'Puis-je reprendre là où je me suis arrêté ?', a: ['Oui, avec un compte. L’onglet « Ma liste » garde votre historique et l’accueil propose « Continuer à regarder ».'] },
    ] },
    { title: 'Gagner des pièces', items: [
      { q: 'La connexion quotidienne', a: [`Réclamez vos pièces chaque jour : ${n.checkin} pièces du jour 1 au jour ${n.days}, puis le cycle recommence au jour 1.`, `Sans connexion pendant ${n.reset} heures, vous revenez au jour 1.`] },
      { q: 'Les publicités récompensées', a: [`Regardez une publicité d’au moins ${n.adSec} secondes pour gagner ${n.adCoins} pièces, jusqu’à ${n.adLimit} fois par période de 24 heures.`] },
      { q: 'Les quêtes', a: ['Dans l’onglet Récompenses : quêtes du jour (consulter des séries, lire des publications…), quêtes récurrentes et quêtes uniques.', 'Quête spéciale : regarder 10 saisons complètes rapporte 1 000 pièces. Une saison compte seulement si chaque épisode a été regardé au moins à moitié, sans en sauter. Si un épisode manque, la quête vous indique lequel.'] },
      { q: 'Inviter des amis', a: [`Partagez votre lien d’invitation depuis le Profil ou l’onglet Récompenses. Vous gagnez ${n.invite} pièces pour chaque ami qui crée son compte avec votre code et confirme son e-mail.`] },
      { q: 'Comment recevoir mes pièces ?', a: ['Les pièces des quêtes, des invitations et des publicités ne sont pas versées automatiquement : quand c’est terminé, le bouton « Réclamer » apparaît. Appuyez dessus pour les recevoir.', 'Une quête unique déjà réclamée disparaît de la liste ; une quête du jour revient le lendemain.'] },
    ] },
    { title: 'Devenir VIP', items: [
      { q: 'Que comprend l’abonnement VIP ?', a: ['Tous les épisodes publiés, sans publicité, les séries réservées aux VIP, les avant-premières, le téléchargement des épisodes dans votre galerie, des films au choix (1 par semaine, 3 par mois, tous avec l’annuel) et la possibilité de demander un film ou une série précis. Les commentaires sont ouverts à tous les membres.'] },
      { q: 'Que se passe-t-il à la fin du VIP ?', a: ['Vous n’avez plus accès à tout le catalogue. Les épisodes et les films regardés en entier pendant votre abonnement restent débloqués pour toujours ; ceux que vous n’avez pas terminés se verrouillent à nouveau.', 'Les épisodes débloqués avec des pièces ou des publicités et les films achetés restent à vous, même sans les avoir terminés.'] },
      { q: 'Comment télécharger un épisode ?', a: ['Réservé aux VIP : pendant la lecture, touchez « ⋯ » puis « Télécharger l’épisode ». La vidéo arrive dans votre galerie (dossier Téléchargements), avec le filigrane « Regardez sur Drama Flow ». Sans abonnement VIP, le bouton ouvre la page d’abonnement.'] },
      { q: 'Quels sont les prix ?', a: [`VIP 24 h : ${price('sub_daily')} · VIP hebdo : ${price('sub_weekly')} · VIP mensuel : ${price('sub_monthly')} · VIP annuel : ${price('sub_yearly')}.`, 'Les tarifs hebdo et mensuel actuels sont une promo de fin d’année, valable jusqu’au 9 janvier.'] },
      { q: 'Comment payer ?', a: ['Choisissez une formule dans « Devenir VIP » puis payez par mobile money ou carte. L’accès s’active dès la confirmation du paiement.'] },
      { q: 'Retirer la publicité sans abonnement', a: ['L’option « Sans publicité à vie » se paie une seule fois dans le Portefeuille.'] },
    ] },
    { title: 'Compte et aide', items: [
      { q: 'J’ai oublié mon mot de passe', a: ['Sur l’écran de connexion, appuyez sur « Mot de passe oublié ? » : vous recevez un lien par e-mail pour en choisir un nouveau.'] },
      { q: 'Recevoir les nouveaux épisodes', a: ['Dans Notifications, appuyez sur « Activer » pour recevoir les alertes sur votre téléphone, même sans compte.'] },
      { q: 'Changer de langue ou de devise', a: ['Dans le Profil ou les Paramètres : français, anglais, espagnol, arabe, chinois, coréen ou japonais, et la devise : FCFA, euro ou dollar.'] },
    ] },
  ];

  const EN_: { title: string; items: QA[] }[] = [
    { title: 'Getting started', items: [
      { q: 'What is Drama Flow?', a: ['A short vertical drama app: episodes of a few minutes, new episodes every day, in French and soon in English.'] },
      { q: 'Do I need an account to watch?', a: ['No. The first episodes of every series are free, even without an account.', 'To unlock the rest, earn coins, complete quests, follow series and keep your history, create a free account with your email and a password.'] },
      { q: 'How many coins do I start with?', a: [`Everyone starts with ${n.guest} coins. Creating an account adds ${n.signup}, so you start with ${n.welcome} coins.`] },
      { q: 'Do I stay signed in?', a: ['Yes. You sign in once; your account stays open on the device until you sign out in Settings.'] },
    ] },
    { title: 'Watching episodes', items: [
      { q: 'How do I unlock an episode?', a: [
        `With ads: watch ${n.unlockAds} ads and the episode unlocks automatically. Available for ${n.unlockLimit} episodes per day.`,
        'With coins: usually 60 coins per episode (the price is shown before you pay). An unlocked episode stays unlocked forever.',
        'With VIP: every episode is open, with no ads.'] },
      { q: 'Why do some episodes show “VIP”?', a: ['Some series and early releases are for VIP members only. They cannot be unlocked with coins or ads.'] },
      { q: 'Can I pick up where I left off?', a: ['Yes, with an account. “My list” keeps your history and Home offers “Continue watching”.'] },
    ] },
    { title: 'Earning coins', items: [
      { q: 'Daily check-in', a: [`Claim your coins every day: ${n.checkin} coins from day 1 to day ${n.days}, then the cycle starts again at day 1.`, `If you don’t sign in for ${n.reset} hours, you go back to day 1.`] },
      { q: 'Rewarded ads', a: [`Watch an ad of at least ${n.adSec} seconds to earn ${n.adCoins} coins, up to ${n.adLimit} times per 24 hours.`] },
      { q: 'Quests', a: ['In the Rewards tab: daily quests (browse series, read posts…), recurring quests and one-time quests.', 'Special quest: watching 10 full seasons earns 1,000 coins. A season only counts if every episode was watched at least halfway, without skipping. If one is missing, the quest tells you which.'] },
      { q: 'Invite friends', a: [`Share your invite link from Profile or Rewards. You earn ${n.invite} coins for each friend who creates an account with your code and confirms their email.`] },
      { q: 'How do I get my coins?', a: ['Coins from quests, invites and ads are not added automatically: when a task is done, a “Claim” button appears. Tap it to receive them.', 'A one-time quest disappears once claimed; daily quests come back the next day.'] },
    ] },
    { title: 'Becoming VIP', items: [
      { q: 'What does VIP include?', a: ['Every published episode, no ads, VIP-only series, early releases, writing comments and downloading episodes straight to your gallery.'] },
      { q: 'What happens when VIP ends?', a: ['The whole catalogue is no longer open. Episodes and films you watched all the way through while you were VIP stay unlocked for good; the ones you did not finish lock again.', 'Episodes unlocked with coins or ads and films you bought stay yours, even if you have not finished them.'] },
      { q: 'How do I download an episode?', a: ['VIP only: while watching, tap “⋯” then “Download episode”. The video goes to your gallery (Downloads folder) with the “Watch on Drama Flow” watermark. Without VIP, the button opens the subscription page.'] },
      { q: 'What are the prices?', a: [`VIP 24 h: ${price('sub_daily')} · Weekly VIP: ${price('sub_weekly')} · Monthly VIP: ${price('sub_monthly')} · Yearly VIP: ${price('sub_yearly')}.`, 'Current weekly and monthly prices are an end-of-year offer, valid until 9 January.'] },
      { q: 'How do I pay?', a: ['Pick a plan in “Become VIP” and pay by mobile money or card. Access starts as soon as the payment is confirmed.'] },
      { q: 'Remove ads without subscribing', a: ['The one-time “Ad-free for life” option is in your Wallet.'] },
    ] },
    { title: 'Account and help', items: [
      { q: 'I forgot my password', a: ['On the sign-in screen, tap “Forgot password?”: you’ll get an email link to choose a new one.'] },
      { q: 'Get new episode alerts', a: ['In Notifications, tap “Turn on” to get alerts on your phone, even without an account.'] },
      { q: 'Change language or currency', a: ['In Profile or Settings: French, English, Spanish, Arabic, Chinese, Korean or Japanese, and the currency: FCFA, euro or dollar.'] },
    ] },
  ];

  const AR_: { title: string; items: QA[] }[] = [
    { title: 'البداية', items: [
      { q: 'ما هو Drama Flow؟', a: ['تطبيق مسلسلات قصيرة بالشاشة العمودية: حلقات من بضع دقائق، وحلقات جديدة كل يوم.'] },
      { q: 'هل أحتاج إلى حساب للمشاهدة؟', a: ['لا. الحلقات الأولى من كل مسلسل مجانية حتى بدون حساب.', 'لفتح الباقي وكسب العملات وإكمال المهام ومتابعة المسلسلات وحفظ سجلك، أنشئ حسابًا مجانيًا ببريدك الإلكتروني وكلمة مرور.'] },
      { q: 'كم عملة أبدأ بها؟', a: [`يبدأ الجميع بـ ${n.guest} عملة. إنشاء حساب يضيف ${n.signup}، فتبدأ بـ ${n.welcome} عملة.`] },
      { q: 'هل أبقى متصلًا؟', a: ['نعم. تسجّل الدخول مرة واحدة ويبقى حسابك مفتوحًا على الجهاز حتى تسجّل الخروج من الإعدادات.'] },
    ] },
    { title: 'مشاهدة الحلقات', items: [
      { q: 'كيف أفتح حلقة؟', a: [
        `بالإعلانات: شاهد ${n.unlockAds} إعلانات وتُفتح الحلقة تلقائيًا. متاح لـ ${n.unlockLimit} حلقات يوميًا.`,
        'بالعملات: عادةً 60 عملة للحلقة (يظهر السعر قبل الدفع). الحلقة المفتوحة تبقى مفتوحة دائمًا.',
        'مع VIP: كل الحلقات مفتوحة وبدون إعلانات.'] },
      { q: 'لماذا تظهر بعض الحلقات بعلامة «VIP»؟', a: ['بعض المسلسلات والعروض الأولى مخصصة لأعضاء VIP فقط، ولا يمكن فتحها بالعملات أو الإعلانات.'] },
      { q: 'هل يمكنني المتابعة من حيث توقفت؟', a: ['نعم، مع حساب. تحفظ «قائمتي» سجلك وتقترح الصفحة الرئيسية «متابعة المشاهدة».'] },
    ] },
    { title: 'كسب العملات', items: [
      { q: 'الحضور اليومي', a: [`استلم عملاتك كل يوم: ${n.checkin} عملة من اليوم 1 إلى اليوم ${n.days}، ثم تبدأ الدورة من جديد.`, `إذا لم تسجّل الدخول لمدة ${n.reset} ساعة، تعود إلى اليوم 1.`] },
      { q: 'إعلانات المكافآت', a: [`شاهد إعلانًا لا يقل عن ${n.adSec} ثانية لتكسب ${n.adCoins} عملة، حتى ${n.adLimit} مرات كل 24 ساعة.`] },
      { q: 'المهام', a: ['في تبويب المكافآت: مهام يومية (تصفّح المسلسلات، قراءة المنشورات…)، ومهام متكررة، ومهام لمرة واحدة.', 'مهمة خاصة: مشاهدة 10 مواسم كاملة تمنحك 1000 عملة. لا يُحتسب الموسم إلا إذا شوهدت كل حلقة إلى نصفها على الأقل دون تخطٍّ.'] },
      { q: 'ادعُ أصدقاءك', a: [`شارك رابط دعوتك من الملف الشخصي أو المكافآت. تكسب ${n.invite} عملة عن كل صديق ينشئ حسابًا برمزك ويؤكد بريده.`] },
      { q: 'كيف أستلم عملاتي؟', a: ['عملات المهام والدعوات والإعلانات لا تُضاف تلقائيًا: عند إكمال المهمة يظهر زر «استلام». المسه لتحصل عليها.'] },
    ] },
    { title: 'الاشتراك في VIP', items: [
      { q: 'ماذا يتضمن VIP؟', a: ['كل الحلقات المنشورة، بدون إعلانات، مسلسلات VIP، العروض الأولى، كتابة التعليقات وتنزيل الحلقات مباشرة إلى معرض الصور.'] },
      { q: 'ماذا يحدث عند انتهاء VIP؟', a: ['لا يعود الكتالوج كله مفتوحًا. الحلقات والأفلام التي شاهدتها كاملةً أثناء اشتراكك تبقى مفتوحة دائمًا، أما التي لم تكملها فتُقفل من جديد.', 'الحلقات المفتوحة بالعملات أو الإعلانات والأفلام المشتراة تبقى لك حتى لو لم تكملها.'] },
      { q: 'كيف أنزّل حلقة؟', a: ['لأعضاء VIP فقط: أثناء المشاهدة، المس «⋯» ثم «تنزيل الحلقة». يصل الفيديو إلى معرض الصور مع علامة «Regardez sur Drama Flow». بدون VIP، يفتح الزر صفحة الاشتراك.'] },
      { q: 'ما هي الأسعار؟', a: [`VIP لمدة 24 ساعة: ${price('sub_daily')} · VIP أسبوعي: ${price('sub_weekly')} · VIP شهري: ${price('sub_monthly')} · VIP سنوي: ${price('sub_yearly')}.`, 'تُعرض الأسعار بعملة بلدك؛ يتم الدفع بالفرنك CFA ويحوّل بنكك عند الحاجة.'] },
      { q: 'كيف أدفع؟', a: ['اختر خطة في «اشترك في VIP» وادفع عبر المحفظة الإلكترونية أو البطاقة. يبدأ الوصول فور تأكيد الدفع.'] },
      { q: 'إزالة الإعلانات دون اشتراك', a: ['خيار «بدون إعلانات مدى الحياة» بدفعة واحدة موجود في محفظتك.'] },
    ] },
    { title: 'الحساب والمساعدة', items: [
      { q: 'نسيت كلمة المرور', a: ['في شاشة تسجيل الدخول، المس «نسيت كلمة المرور؟»: ستصلك رسالة برابط لاختيار كلمة جديدة.'] },
      { q: 'تلقي تنبيهات الحلقات الجديدة', a: ['في الإشعارات، المس «تفعيل» لتلقي التنبيهات على هاتفك، حتى بدون حساب.'] },
      { q: 'تغيير اللغة أو العملة', a: ['في الملف الشخصي أو الإعدادات: الفرنسية أو الإنجليزية أو الإسبانية أو العربية أو الصينية أو الكورية أو اليابانية، والعملة: الفرنك CFA أو اليورو أو الدولار.'] },
    ] },
  ];

  const JA_: { title: string; items: QA[] }[] = [
    { title: 'はじめに', items: [
      { q: 'Drama Flowとは？', a: ['縦型ショートドラマのアプリです。1話数分、毎日新しいエピソードが配信されます。'] },
      { q: '視聴にアカウントは必要？', a: ['いいえ。各シリーズの最初のエピソードはアカウントなしでも無料です。', '続きの解放、コイン獲得、クエスト、フォロー、視聴履歴の保存には、メールアドレスとパスワードで無料アカウントを作成してください。'] },
      { q: '最初のコインは？', a: [`全員${n.guest}コインからスタート。アカウント作成で${n.signup}コイン追加、合計${n.welcome}コインになります。`] },
      { q: 'ログインしたままになる？', a: ['はい。一度ログインすれば、設定からログアウトするまでその端末でログインしたままです。'] },
    ] },
    { title: 'エピソードを見る', items: [
      { q: 'エピソードの解放方法は？', a: [
        `広告で：広告を${n.unlockAds}本見ると自動で解放。1日${n.unlockLimit}話まで。`,
        'コインで：通常1話60コイン（支払い前に価格が表示されます）。解放したエピソードはずっと見られます。',
        'VIPで：すべてのエピソードが広告なしで見放題。'] },
      { q: '「VIP」と表示されるエピソードは？', a: ['一部のシリーズや先行公開はVIP会員限定です。コインや広告では解放できません。'] },
      { q: '続きから見られる？', a: ['はい、アカウントがあれば。「マイリスト」に履歴が残り、ホームに「続きを見る」が表示されます。'] },
    ] },
    { title: 'コインを獲得', items: [
      { q: 'デイリーログイン', a: [`毎日コインを受け取れます：1日目から${n.days}日目まで ${n.checkin} コイン、その後また1日目から。`, `${n.reset}時間ログインしないと1日目に戻ります。`] },
      { q: 'リワード広告', a: [`${n.adSec}秒以上の広告を見ると${n.adCoins}コイン、24時間に${n.adLimit}回まで。`] },
      { q: 'クエスト', a: ['報酬タブに、デイリークエスト（シリーズを見る、投稿を読む…）、繰り返しクエスト、1回限りのクエストがあります。', 'スペシャルクエスト：10シーズンを完走すると1,000コイン。各エピソードを飛ばさず半分以上視聴した場合のみカウントされます。'] },
      { q: '友だちを招待', a: [`プロフィールまたは報酬から招待リンクをシェア。あなたのコードでアカウントを作成しメールを確認した友だち1人につき${n.invite}コイン。`] },
      { q: 'コインの受け取り方は？', a: ['クエスト・招待・広告のコインは自動では加算されません。達成すると「受け取る」ボタンが表示されるのでタップしてください。'] },
    ] },
    { title: 'VIPに登録', items: [
      { q: 'VIPの内容は？', a: ['公開中の全エピソード、広告なし、VIP限定シリーズ、先行公開、コメントの書き込み、ギャラリーへの直接ダウンロード。'] },
      { q: 'VIPが終わったら？', a: ['全話見放題ではなくなります。VIP中に最後まで視聴したエピソードと映画はずっと見られますが、途中までのものは再びロックされます。', 'コインや広告で解放したエピソードと購入した映画は、見終わっていなくてもずっと見られます。'] },
      { q: 'エピソードをダウンロードするには？', a: ['VIP限定：視聴中に「⋯」→「エピソードをダウンロード」をタップ。動画は「Regardez sur Drama Flow」の透かし入りでギャラリーに保存されます。VIPでない場合は登録ページが開きます。'] },
      { q: '料金は？', a: [`VIP 24時間：${price('sub_daily')} · 週間VIP：${price('sub_weekly')} · 月間VIP：${price('sub_monthly')} · 年間VIP：${price('sub_yearly')}。`, '価格はお住まいの国の通貨で表示されます。お支払いはFCFAで行われ、必要に応じて銀行が換算します。'] },
      { q: '支払い方法は？', a: ['「VIPに登録」でプランを選び、モバイルマネーまたはカードでお支払いください。支払いが確認され次第すぐに利用できます。'] },
      { q: '登録せずに広告を消すには', a: ['1回払いの「永久広告なし」がウォレットにあります。'] },
    ] },
    { title: 'アカウントとヘルプ', items: [
      { q: 'パスワードを忘れた', a: ['ログイン画面で「パスワードをお忘れですか？」をタップすると、新しいパスワードを設定するリンクがメールで届きます。'] },
      { q: '新エピソードの通知を受け取る', a: ['通知画面で「オンにする」をタップすると、アカウントなしでもスマホで通知を受け取れます。'] },
      { q: '言語や通貨の変更', a: ['プロフィールまたは設定から：フランス語・英語・スペイン語・アラビア語・中国語・韓国語・日本語、通貨はFCFA・ユーロ・ドル。'] },
    ] },
  ];


  const ES_: { title: string; items: QA[] }[] = [
    { title: 'Primeros pasos', items: [
      { q: '¿Qué es Drama Flow?', a: ['Una app de dramas cortos en formato vertical: episodios de pocos minutos y nuevos episodios cada día.'] },
      { q: '¿Necesito una cuenta para ver?', a: ['No. Los primeros episodios de cada serie son gratis, incluso sin cuenta.', 'Para desbloquear el resto, ganar monedas, hacer misiones, seguir series y guardar tu historial, crea una cuenta gratis con tu correo y una contraseña.'] },
      { q: '¿Con cuántas monedas empiezo?', a: [`Todos empiezan con ${n.guest} monedas. Al crear una cuenta recibes ${n.signup} más, es decir ${n.welcome} monedas.`] },
      { q: '¿Sigo conectado?', a: ['Sí. Inicias sesión una vez y tu cuenta queda abierta en el dispositivo hasta que cierres sesión en Ajustes.'] },
    ] },
    { title: 'Ver episodios', items: [
      { q: '¿Cómo desbloqueo un episodio?', a: [
        `Con anuncios: mira ${n.unlockAds} anuncios y el episodio se desbloquea solo. Disponible para ${n.unlockLimit} episodios al día.`,
        'Con monedas: normalmente 60 monedas por episodio (el precio se muestra antes de pagar). Un episodio desbloqueado lo es para siempre.',
        'Con VIP: todos los episodios, sin anuncios.'] },
      { q: '¿Por qué algunos episodios llevan «VIP»?', a: ['Algunas series y estrenos anticipados son solo para miembros VIP: no se desbloquean con monedas ni anuncios.'] },
      { q: '¿Puedo seguir donde lo dejé?', a: ['Sí, con una cuenta. «Mi lista» guarda tu historial y el inicio te propone «Seguir viendo».'] },
    ] },
    { title: 'Ganar monedas', items: [
      { q: 'Recompensa diaria', a: [`Recoge tus monedas cada día: ${n.checkin} monedas del día 1 al día ${n.days}, y luego el ciclo vuelve a empezar.`, `Si no te conectas durante ${n.reset} h, vuelves al día 1.`] },
      { q: 'Anuncios con recompensa', a: [`Mira un anuncio de al menos ${n.adSec} s para ganar ${n.adCoins} monedas, hasta ${n.adLimit} veces cada 24 h.`] },
      { q: 'Misiones', a: ['En la pestaña Recompensas: misiones diarias (explorar series, leer publicaciones…), recurrentes y únicas.', 'Misión especial: ver 10 temporadas completas da 1000 monedas. Cada episodio debe verse al menos hasta la mitad, sin saltos.'] },
      { q: 'Invita a tus amigos', a: [`Comparte tu enlace desde el Perfil o Recompensas. Ganas ${n.invite} monedas por cada amigo que cree una cuenta con tu código y confirme su correo.`] },
      { q: '¿Cómo recibo mis monedas?', a: ['Las monedas de misiones, invitaciones y anuncios no se suman solas: al completar la misión aparece un botón «Recibir». Tócalo para obtenerlas.'] },
    ] },
    { title: 'Suscripción VIP', items: [
      { q: '¿Qué incluye el VIP?', a: ['Todos los episodios publicados, sin anuncios, series VIP, estrenos anticipados, escribir comentarios y descargar los episodios directamente en tu galería.'] },
      { q: '¿Qué pasa cuando termina el VIP?', a: ['Ya no tienes todo el catálogo. Los episodios y películas que viste completos durante tu suscripción quedan desbloqueados para siempre; los que no terminaste se bloquean de nuevo.', 'Los episodios desbloqueados con monedas o anuncios y las películas compradas siguen siendo tuyos, aunque no los hayas terminado.'] },
      { q: '¿Cómo descargo un episodio?', a: ['Solo VIP: durante la reproducción, toca «⋯» y luego «Descargar el episodio». El vídeo llega a tu galería con la marca de agua de Drama Flow. Sin VIP, el botón abre la página de suscripción.'] },
      { q: '¿Cuáles son los precios?', a: [`VIP 24 h: ${price('sub_daily')} · VIP semanal: ${price('sub_weekly')} · VIP mensual: ${price('sub_monthly')} · VIP anual: ${price('sub_yearly')}.`, 'Los precios se muestran en la moneda de tu país; el pago se hace en FCFA y tu banco convierte si hace falta.'] },
      { q: '¿Cómo pago?', a: ['Elige un plan en «Hazte VIP» y paga con monedero móvil o tarjeta. El acceso empieza en cuanto se confirma el pago.'] },
      { q: 'Quitar los anuncios sin suscripción', a: ['La opción «Sin anuncios de por vida», en un solo pago, está en tu monedero.'] },
    ] },
    { title: 'Cuenta y ayuda', items: [
      { q: 'Olvidé mi contraseña', a: ['En la pantalla de inicio de sesión, toca «¿Olvidaste tu contraseña?»: recibirás un correo con un enlace para elegir una nueva.'] },
      { q: 'Recibir avisos de nuevos episodios', a: ['En Notificaciones, toca «Activar» para recibir los avisos en tu teléfono, incluso sin cuenta.'] },
      { q: 'Cambiar el idioma o la moneda', a: ['En el Perfil o los Ajustes: francés, inglés, español, árabe, chino, coreano o japonés, y la moneda: FCFA, euro o dólar.'] },
    ] },
  ];

  const ZH_: { title: string; items: QA[] }[] = [
    { title: '入门', items: [
      { q: 'Drama Flow 是什么？', a: ['一款竖屏短剧应用：每集几分钟，每天都有新剧集。'] },
      { q: '观看需要账号吗？', a: ['不需要。每部剧的前几集无需账号即可免费观看。', '想解锁后续剧集、赚金币、做任务、追剧并保存观看记录，请用邮箱和密码免费注册。'] },
      { q: '一开始有多少金币？', a: [`每个人都有 ${n.guest} 金币。注册账号再送 ${n.signup}，共 ${n.welcome} 金币。`] },
      { q: '会一直保持登录吗？', a: ['会。登录一次后，账号会在该设备上保持登录，直到你在设置中退出。'] },
    ] },
    { title: '观看剧集', items: [
      { q: '如何解锁剧集？', a: [
        `看广告：看 ${n.unlockAds} 个广告即可自动解锁，每天最多 ${n.unlockLimit} 集。`,
        '用金币：通常每集 60 金币（付款前会显示价格）。解锁后永久有效。',
        '开通 VIP：全部剧集，无广告。'] },
      { q: '为什么有些剧集标着“VIP”？', a: ['部分剧集和抢先看仅限 VIP 会员，不能用金币或广告解锁。'] },
      { q: '可以接着上次看吗？', a: ['可以，需要账号。“我的片单”会保存观看记录，首页会显示“继续观看”。'] },
    ] },
    { title: '赚金币', items: [
      { q: '每日签到', a: [`每天领取金币：第 1 天到第 ${n.days} 天每天 ${n.checkin} 金币，之后重新开始。`, `${n.reset} 小时未登录会回到第 1 天。`] },
      { q: '奖励广告', a: [`看一个至少 ${n.adSec} 秒的广告可得 ${n.adCoins} 金币，每 24 小时最多 ${n.adLimit} 次。`] },
      { q: '任务', a: ['在福利页：每日任务（浏览剧集、阅读动态…）、循环任务和一次性任务。', '特别任务：看完 10 整季可得 1000 金币。每集需不跳过地至少看一半才算。'] },
      { q: '邀请好友', a: [`在个人资料或福利页分享邀请链接。每位用你的邀请码注册并验证邮箱的好友，你得 ${n.invite} 金币。`] },
      { q: '金币怎么领取？', a: ['任务、邀请和广告的金币不会自动到账：完成后会出现“领取”按钮，点击即可。'] },
    ] },
    { title: '开通 VIP', items: [
      { q: 'VIP 包含什么？', a: ['全部已上线剧集、无广告、VIP 剧集、抢先看、发表评论，以及将剧集直接下载到相册。'] },
      { q: 'VIP 到期后会怎样？', a: ['不能再畅看全部剧集。订阅期间完整看完的剧集和电影会永久解锁，没有看完的会重新锁定。', '用金币或广告解锁的剧集以及购买的电影，即使没看完也永久属于您。'] },
      { q: '如何下载剧集？', a: ['仅限 VIP：播放时点击“⋯”，再点“下载本集”。视频会带 Drama Flow 水印保存到相册。非 VIP 会打开订阅页面。'] },
      { q: '价格是多少？', a: [`VIP 24 小时：${price('sub_daily')} · VIP 周卡：${price('sub_weekly')} · VIP 月卡：${price('sub_monthly')} · VIP 年卡：${price('sub_yearly')}。`, '价格以你所在国家的货币显示；以 FCFA 付款，必要时由银行换算。'] },
      { q: '如何付款？', a: ['在“开通 VIP”中选择套餐，用手机钱包或银行卡付款。付款确认后立即生效。'] },
      { q: '不订阅也能去广告吗？', a: ['钱包里有一次性付款的“终身免广告”选项。'] },
    ] },
    { title: '账号与帮助', items: [
      { q: '忘记密码', a: ['在登录页点击“忘记密码？”，你会收到一封邮件，用其中的链接设置新密码。'] },
      { q: '接收新剧集提醒', a: ['在通知页点击“开启”，即使没有账号也能在手机上收到提醒。'] },
      { q: '更改语言或货币', a: ['在个人资料或设置中：法语、英语、西班牙语、阿拉伯语、中文、韩语或日语；货币：FCFA、欧元或美元。'] },
    ] },
  ];

  const KO_: { title: string; items: QA[] }[] = [
    { title: '시작하기', items: [
      { q: 'Drama Flow란?', a: ['세로형 숏드라마 앱이에요. 한 화에 몇 분, 매일 새 에피소드가 올라와요.'] },
      { q: '보려면 계정이 필요한가요?', a: ['아니요. 각 시리즈의 처음 몇 화는 계정 없이도 무료예요.', '나머지 잠금 해제, 코인 모으기, 퀘스트, 시리즈 팔로우, 시청 기록 저장을 하려면 이메일과 비밀번호로 무료 계정을 만드세요.'] },
      { q: '처음에 코인은 얼마나 있나요?', a: [`누구나 ${n.guest}코인으로 시작해요. 계정을 만들면 ${n.signup}코인을 더 받아 ${n.welcome}코인이 돼요.`] },
      { q: '로그인 상태가 유지되나요?', a: ['네. 한 번 로그인하면 설정에서 로그아웃할 때까지 그 기기에서 계속 로그인돼 있어요.'] },
    ] },
    { title: '에피소드 보기', items: [
      { q: '에피소드는 어떻게 잠금 해제하나요?', a: [
        `광고로: 광고 ${n.unlockAds}개를 보면 자동으로 잠금 해제돼요. 하루 ${n.unlockLimit}화까지 가능해요.`,
        '코인으로: 보통 1화에 60코인이에요(결제 전에 가격이 표시돼요). 잠금 해제한 에피소드는 계속 볼 수 있어요.',
        'VIP로: 모든 에피소드를 광고 없이 볼 수 있어요.'] },
      { q: '“VIP” 표시가 있는 에피소드는?', a: ['일부 시리즈와 선공개는 VIP 회원 전용이라 코인이나 광고로는 잠금 해제할 수 없어요.'] },
      { q: '보던 곳부터 이어 볼 수 있나요?', a: ['네, 계정이 있으면 돼요. “내 목록”에 기록이 남고 홈에 “이어 보기”가 표시돼요.'] },
    ] },
    { title: '코인 모으기', items: [
      { q: '출석 체크', a: [`매일 코인을 받으세요: 1일차부터 ${n.days}일차까지 ${n.checkin}코인, 그다음 다시 시작해요.`, `${n.reset}시간 동안 접속하지 않으면 1일차로 돌아가요.`] },
      { q: '보상형 광고', a: [`${n.adSec}초 이상 광고를 보면 ${n.adCoins}코인, 24시간에 ${n.adLimit}번까지예요.`] },
      { q: '퀘스트', a: ['리워드 탭에 일일 퀘스트(시리즈 둘러보기, 게시물 읽기…), 반복 퀘스트, 1회성 퀘스트가 있어요.', '스페셜 퀘스트: 시즌 10개를 완주하면 1,000코인. 모든 에피소드를 건너뛰지 않고 절반 이상 봐야 인정돼요.'] },
      { q: '친구 초대', a: [`프로필이나 리워드에서 초대 링크를 공유하세요. 내 코드로 계정을 만들고 이메일을 인증한 친구 1명당 ${n.invite}코인을 받아요.`] },
      { q: '코인은 어떻게 받나요?', a: ['퀘스트, 초대, 광고 코인은 자동으로 들어오지 않아요. 완료하면 “받기” 버튼이 나타나니 눌러서 받으세요.'] },
    ] },
    { title: 'VIP 구독', items: [
      { q: 'VIP에는 무엇이 포함되나요?', a: ['공개된 모든 에피소드, 광고 없음, VIP 시리즈, 선공개, 댓글 쓰기, 에피소드를 갤러리에 바로 다운로드.'] },
      { q: 'VIP가 끝나면 어떻게 되나요?', a: ['전체 카탈로그는 더 이상 볼 수 없어요. 구독 중에 끝까지 본 에피소드와 영화는 계속 볼 수 있지만, 끝까지 보지 않은 것은 다시 잠겨요.', '코인이나 광고로 잠금 해제한 에피소드와 구매한 영화는 끝까지 보지 않아도 계속 볼 수 있어요.'] },
      { q: '에피소드는 어떻게 다운로드하나요?', a: ['VIP 전용: 시청 중 “⋯”를 누르고 “에피소드 다운로드”를 선택하세요. 영상이 Drama Flow 워터마크와 함께 갤러리에 저장돼요. VIP가 아니면 구독 페이지가 열려요.'] },
      { q: '가격은 얼마인가요?', a: [`VIP 24시간: ${price('sub_daily')} · 주간 VIP: ${price('sub_weekly')} · 월간 VIP: ${price('sub_monthly')} · 연간 VIP: ${price('sub_yearly')}.`, '가격은 거주 국가의 통화로 표시돼요. 결제는 FCFA로 이루어지며 필요하면 은행이 환전해요.'] },
      { q: '결제는 어떻게 하나요?', a: ['“VIP 되기”에서 요금제를 고르고 모바일 머니나 카드로 결제하세요. 결제가 확인되면 바로 이용할 수 있어요.'] },
      { q: '구독 없이 광고를 없애려면', a: ['1회 결제로 “평생 광고 제거”를 지갑에서 구매할 수 있어요.'] },
    ] },
    { title: '계정 및 도움말', items: [
      { q: '비밀번호를 잊어버렸어요', a: ['로그인 화면에서 “비밀번호를 잊으셨나요?”를 누르면 새 비밀번호를 정하는 링크가 이메일로 와요.'] },
      { q: '새 에피소드 알림 받기', a: ['알림 화면에서 “켜기”를 누르면 계정이 없어도 휴대폰으로 알림을 받을 수 있어요.'] },
      { q: '언어나 통화 바꾸기', a: ['프로필이나 설정에서: 프랑스어, 영어, 스페인어, 아랍어, 중국어, 한국어, 일본어, 통화는 FCFA, 유로, 달러.'] },
    ] },
  ];

  const sections = { fr: FR, en: EN_, es: ES_, ar: AR_, zh: ZH_, ko: KO_, ja: JA_ }[lang];
  return (
    <main className="page faq">
      <h1>{t('Aide et questions fréquentes')}</h1>
      {sections.map((s) => (
        <section key={s.title}>
          <h2>{s.title}</h2>
          {s.items.map((x) => (
            <details key={x.q}><summary>{x.q}</summary>{x.a.map((p, i) => <p key={i}>{p}</p>)}</details>
          ))}
        </section>
      ))}
      <section className="card contact-cards">
        <h2>{t('Nous contacter')}</h2>
        <a className="contact-card" href={supportMail(profile?.id)}>
          <b>{t('Service client')}</b><small>{t('Une question ou un souci pour utiliser l’application ? Écrivez-nous, réponse par e-mail.')}</small></a>
        <a className="contact-card" href={feedbackMail(profile?.id)}>
          <b>{t('Donner mon avis')}</b><small>{t('Ce qui vous plaît, ce qu’on peut améliorer, les séries que vous voulez voir.')}</small></a>
      </section>
      <p className="center"><Link className="btn-primary" to="/recompenses">{t('Gagner des récompenses')}</Link></p>
    </main>
  );
}
