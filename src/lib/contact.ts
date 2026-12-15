import { tr } from './i18n';

/** Adresse unique qui reçoit l’aide et les avis des membres. */
export const SUPPORT_EMAIL = 'supportotakus@gmail.com';

const device = () => {
  const ua = navigator.userAgent;
  const os = /Android [\d.]+/.exec(ua)?.[0] ?? /iPhone OS [\d_]+/.exec(ua)?.[0]?.replace(/_/g, '.') ?? (/Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'Mac' : 'autre');
  const browser = /OPR\//.test(ua) ? 'Opera' : /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : /Firefox\//.test(ua) ? 'Firefox' : 'autre';
  return `${os} · ${browser}`;
};
const mailto = (subject: string, body: string) =>
  `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

/** Service client : aide à l’utilisation de l’application (objet déjà rempli). */
export function supportMail(memberId?: string | null) {
  return mailto('[Drama Flow] Aide à l’utilisation – service client',
    `${tr('Bonjour,')}\n\n${tr('Mon problème ou ma question :')}\n\n\n${tr('Page concernée :')} ${location.pathname}\n`
    + `${tr('Identifiant membre :')} ${memberId ? memberId.slice(0, 8).toUpperCase() : tr('visiteur sans compte')}\n${tr('Appareil :')} ${device()}\n`);
}

/** Avis client : axes d’amélioration de l’application (objet déjà rempli, distinct du service client). */
export function feedbackMail(memberId?: string | null) {
  return mailto('[Drama Flow] Avis client – axes d’amélioration',
    `${tr('Bonjour,')}\n\n${tr('Ce que j’aime :')}\n\n\n${tr('Ce qui pourrait être amélioré :')}\n\n\n${tr('Une idée ou une série que j’aimerais voir :')}\n\n\n`
    + `${tr('Note sur 5 :')} \n\n${tr('Identifiant membre :')} ${memberId ? memberId.slice(0, 8).toUpperCase() : tr('visiteur sans compte')}\n${tr('Appareil :')} ${device()}\n`);
}
