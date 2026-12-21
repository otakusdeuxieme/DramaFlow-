# Traductions des boutons Google de la page de connexion
import json, re
K = ["Continuer avec Google", "S’inscrire avec Google", "ou avec votre e-mail", "Mettez à jour l’application (Paramètres) pour utiliser Google."]
T = {
 'en': ["Continue with Google", "Sign up with Google", "or with your email", "Update the app (Settings) to use Google."],
 'es': ["Continuar con Google", "Registrarse con Google", "o con tu correo", "Actualiza la app (Ajustes) para usar Google."],
 'ar': ["المتابعة باستخدام Google", "التسجيل باستخدام Google", "أو باستخدام بريدك الإلكتروني", "حدِّث التطبيق (الإعدادات) لاستخدام Google."],
 'zh': ["使用 Google 继续", "使用 Google 注册", "或使用你的邮箱", "请更新应用（设置）以使用 Google 登录。"],
 'ko': ["Google로 계속하기", "Google로 가입하기", "또는 이메일로", "Google을 사용하려면 앱을 업데이트하세요 (설정)."],
 'ja': ["Googleで続ける", "Googleで登録", "またはメールアドレスで", "Googleを使うにはアプリを更新してください（設定）。"],
}
for lang, arr in T.items():
    p = f'src/lib/{lang}.ts'; s = open(p, encoding='utf-8').read()
    have = set(re.findall(r'^\s*"((?:[^"\\]|\\.)*)"\s*:', s, re.M))
    add = ''.join(f'  {json.dumps(k, ensure_ascii=False)}: {json.dumps(v, ensure_ascii=False)},\n' for k, v in zip(K, arr) if k not in have)
    i = s.rstrip().rfind('};'); open(p, 'w', encoding='utf-8').write(s[:i] + add + s[i:])
