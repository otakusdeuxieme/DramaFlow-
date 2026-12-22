import { tr } from './i18n';

export const inviteUrl = (code: string) => `${location.origin}/connexion?ref=${encodeURIComponent(code)}`;

/** Partage le lien d’invitation (menu de partage du téléphone, sinon copie). Renvoie un message à afficher. */
export async function shareInvite(code: string): Promise<string | null> {
  const url = inviteUrl(code);
  const text = tr('Regarde des séries courtes sur Drama Flow. Inscris-toi avec mon code {code} et reçois tes pièces de bienvenue !', { code });
  try {
    if (navigator.share) { await navigator.share({ title: 'Drama Flow', text, url }); return null; }
    await navigator.clipboard.writeText(`${text} ${url}`);
    return tr('Lien d’invitation copié !');
  } catch { return null; }
}
