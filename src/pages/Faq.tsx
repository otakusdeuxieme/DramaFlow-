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
      { q: 'Que comprend l’abonnement VIP ?', a: ['Tous les épisodes publiés, sans publicité, les séries réservées aux VIP, les avant-premières, l’écriture de commentaires et le téléchargement des épisodes directement dans votre galerie.'] },
      { q: 'Que se passe-t-il à la fin du VIP ?', a: ['Vous n’avez plus accès à tout le catalogue, mais vous gardez les épisodes regardés (au moins à moitié) pendant votre abonnement. Les épisodes débloqués avec des pièces ou des pubs le restent pour toujours.'] },
      { q: 'Comment télécharger un épisode ?', a: ['Réservé aux VIP : pendant la lecture, touchez « ⋯ » puis « Télécharger l’épisode ». La vidéo arrive dans votre galerie (dossier Téléchargements), avec le filigrane « Regardez sur Drama Flow ». Sans abonnement VIP, le bouton ouvre la page d’abonnement.'] },
      { q: 'Quels sont les prix ?', a: [`VIP 24 h : ${price('sub_daily')} · VIP hebdo : ${price('sub_weekly')} · VIP mensuel : ${price('sub_monthly')} · VIP annuel : ${price('sub_yearly')}.`, 'Les tarifs hebdo et mensuel actuels sont une promo de fin d’année, valable jusqu’au 9 janvier.'] },
      { q: 'Comment payer ?', a: ['Choisissez une formule dans « Devenir VIP » puis payez par mobile money ou carte. L’accès s’active dès la confirmation du paiement.'] },
      { q: 'Retirer la publicité sans abonnement', a: ['L’option « Sans publicité à vie » se paie une seule fois dans le Portefeuille.'] },
    ] },
    { title: 'Compte et aide', items: [
      { q: 'J’ai oublié mon mot de passe', a: ['Sur l’écran de connexion, appuyez sur « Mot de passe oublié ? » : vous recevez un lien par e-mail pour en choisir un nouveau.'] },
      { q: 'Recevoir les nouveaux épisodes', a: ['Dans Notifications, appuyez sur « Activer » pour recevoir les alertes sur votre téléphone, même sans compte.'] },
      { q: 'Changer de langue ou de devise', a: ['Dans le Profil ou les Paramètres : français, anglais, arabe ou japonais, et la devise : FCFA, euro ou dollar.'] },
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
      { q: 'What happens when VIP ends?', a: ['The whole catalogue is no longer open, but you keep every episode you watched (at least halfway) while you were VIP. Episodes unlocked with coins or ads stay unlocked for good.'] },
      { q: 'How do I download an episode?', a: ['VIP only: while watching, tap “⋯” then “Download episode”. The video goes to your gallery (Downloads folder) with the “Watch on Drama Flow” watermark. Without VIP, the button opens the subscription page.'] },
      { q: 'What are the prices?', a: [`VIP 24 h: ${price('sub_daily')} · Weekly VIP: ${price('sub_weekly')} · Monthly VIP: ${price('sub_monthly')} · Yearly VIP: ${price('sub_yearly')}.`, 'Current weekly and monthly prices are an end-of-year offer, valid until 9 January.'] },
      { q: 'How do I pay?', a: ['Pick a plan in “Become VIP” and pay by mobile money or card. Access starts as soon as the payment is confirmed.'] },
      { q: 'Remove ads without subscribing', a: ['The one-time “Ad-free for life” option is in your Wallet.'] },
    ] },
    { title: 'Account and help', items: [
      { q: 'I forgot my password', a: ['On the sign-in screen, tap “Forgot password?”: you’ll get an email link to choose a new one.'] },
      { q: 'Get new episode alerts', a: ['In Notifications, tap “Turn on” to get alerts on your phone, even without an account.'] },
      { q: 'Change language or currency', a: ['In Profile or Settings: French, English, Arabic or Japanese, and the currency: FCFA, euro or dollar.'] },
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
      { q: 'ماذا يحدث عند انتهاء VIP؟', a: ['لا يعود الكتالوج كله مفتوحًا، لكنك تحتفظ بالحلقات التي شاهدتها (إلى نصفها على الأقل) أثناء اشتراكك. والحلقات المفتوحة بالعملات أو الإعلانات تبقى مفتوحة دائمًا.'] },
      { q: 'كيف أنزّل حلقة؟', a: ['لأعضاء VIP فقط: أثناء المشاهدة، المس «⋯» ثم «تنزيل الحلقة». يصل الفيديو إلى معرض الصور مع علامة «Regardez sur Drama Flow». بدون VIP، يفتح الزر صفحة الاشتراك.'] },
      { q: 'ما هي الأسعار؟', a: [`VIP لمدة 24 ساعة: ${price('sub_daily')} · VIP أسبوعي: ${price('sub_weekly')} · VIP شهري: ${price('sub_monthly')} · VIP سنوي: ${price('sub_yearly')}.`, 'تُعرض الأسعار بعملة بلدك؛ يتم الدفع بالفرنك CFA ويحوّل بنكك عند الحاجة.'] },
      { q: 'كيف أدفع؟', a: ['اختر خطة في «اشترك في VIP» وادفع عبر المحفظة الإلكترونية أو البطاقة. يبدأ الوصول فور تأكيد الدفع.'] },
      { q: 'إزالة الإعلانات دون اشتراك', a: ['خيار «بدون إعلانات مدى الحياة» بدفعة واحدة موجود في محفظتك.'] },
    ] },
    { title: 'الحساب والمساعدة', items: [
      { q: 'نسيت كلمة المرور', a: ['في شاشة تسجيل الدخول، المس «نسيت كلمة المرور؟»: ستصلك رسالة برابط لاختيار كلمة جديدة.'] },
      { q: 'تلقي تنبيهات الحلقات الجديدة', a: ['في الإشعارات، المس «تفعيل» لتلقي التنبيهات على هاتفك، حتى بدون حساب.'] },
      { q: 'تغيير اللغة أو العملة', a: ['في الملف الشخصي أو الإعدادات: الفرنسية أو الإنجليزية أو العربية أو اليابانية، والعملة: الفرنك CFA أو اليورو أو الدولار.'] },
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
      { q: 'VIPが終わったら？', a: ['全話見放題ではなくなりますが、VIP中に（半分以上）視聴したエピソードはずっと見られます。コインや広告で解放したエピソードも永久に見られます。'] },
      { q: 'エピソードをダウンロードするには？', a: ['VIP限定：視聴中に「⋯」→「エピソードをダウンロード」をタップ。動画は「Regardez sur Drama Flow」の透かし入りでギャラリーに保存されます。VIPでない場合は登録ページが開きます。'] },
      { q: '料金は？', a: [`VIP 24時間：${price('sub_daily')} · 週間VIP：${price('sub_weekly')} · 月間VIP：${price('sub_monthly')} · 年間VIP：${price('sub_yearly')}。`, '価格はお住まいの国の通貨で表示されます。お支払いはFCFAで行われ、必要に応じて銀行が換算します。'] },
      { q: '支払い方法は？', a: ['「VIPに登録」でプランを選び、モバイルマネーまたはカードでお支払いください。支払いが確認され次第すぐに利用できます。'] },
      { q: '登録せずに広告を消すには', a: ['1回払いの「永久広告なし」がウォレットにあります。'] },
    ] },
    { title: 'アカウントとヘルプ', items: [
      { q: 'パスワードを忘れた', a: ['ログイン画面で「パスワードをお忘れですか？」をタップすると、新しいパスワードを設定するリンクがメールで届きます。'] },
      { q: '新エピソードの通知を受け取る', a: ['通知画面で「オンにする」をタップすると、アカウントなしでもスマホで通知を受け取れます。'] },
      { q: '言語や通貨の変更', a: ['プロフィールまたは設定から：フランス語・英語・アラビア語・日本語、通貨はFCFA・ユーロ・ドル。'] },
    ] },
  ];

  const sections = { fr: FR, en: EN_, ar: AR_, ja: JA_ }[lang];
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
