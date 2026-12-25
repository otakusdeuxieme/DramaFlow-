import { createClient } from '@supabase/supabase-js';
import { Capacitor } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
import { tr } from './i18n';

export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string;
export const SUPABASE_ANON = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

/** Application Android : la session est gardée dans le stockage natif (Preferences), avec copie locale. */
const nativeStorage = {
  getItem: async (k: string) => (await Preferences.get({ key: k })).value ?? (() => { try { return localStorage.getItem(k); } catch { return null; } })(),
  setItem: async (k: string, v: string) => { await Preferences.set({ key: k, value: v }); try { localStorage.setItem(k, v); } catch { /* plein */ } },
  removeItem: async (k: string) => { await Preferences.remove({ key: k }); try { localStorage.removeItem(k); } catch { /* rien */ } },
};

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON, {
  auth: {
    persistSession: true, autoRefreshToken: true, detectSessionInUrl: true,
    ...(Capacitor.isNativePlatform() ? { storage: nativeStorage } : {}),
  },
});

/** Appelle une Edge Function avec la session courante ; ne lève pas d’exception sur un statut HTTP. */
export async function callFn<T = Record<string, unknown>>(name: string, body: unknown = {}) {
  const { data: { session } } = await supabase.auth.getSession();
  const res = await fetch(`${SUPABASE_URL}/functions/v1/${name}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: SUPABASE_ANON,
      Authorization: `Bearer ${session?.access_token ?? SUPABASE_ANON}`,
    },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as T;
  return { ok: res.ok, status: res.status, data };
}

/** Appelle une fonction SQL et lève une erreur lisible en cas d’échec. */
export async function rpc<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}

const ERRORS: Record<string, string> = {
  insufficient_coins: 'Solde de pièces insuffisant.',
  no_film_credit: 'Vous n’avez plus de film à choisir avec votre abonnement.',
  coins_not_accepted: 'Ce film ne se débloque pas avec des pièces.',
  fcfa_not_accepted: 'Ce film ne s’achète pas en francs.',
  film_not_found: 'Film introuvable.',
  proof_required: 'Envoyez une capture de votre abonnement pour recevoir ces pièces.',
  proof_pending: 'Votre capture est déjà en cours de vérification.',
  daily_cap_reached: 'Vous avez regardé le maximum de vidéos aujourd’hui. Revenez demain !',
  video_limit_reached: 'Vous avez déjà regardé cette vidéo aujourd’hui.',
  watch_to_the_end: 'Regardez la vidéo jusqu’au bout pour recevoir les pièces.',
  too_many_requests: 'Vous avez déjà 5 demandes en cours. Attendez nos réponses.',
  request_closed: 'Cette demande est fermée.',
  not_payable: 'Le prix n’a pas encore été fixé.',
  daily_ad_limit: 'Vous avez utilisé vos déblocages par pub du jour. Revenez demain ou utilisez vos pièces.',
  subscription_required: 'Cette série est réservée aux abonnés.',
  ad_too_short: 'La publicité doit être regardée jusqu’au bout.',
  ad_session_invalid: 'Publicité non validée, réessayez.',
  rate_limited: 'Trop de demandes, patientez un instant.',
  comment_rate_limited: 'Patientez quelques secondes avant de commenter à nouveau.',
  'row-level security': 'Action non autorisée.',
  promo_invalid: 'Code promo invalide ou expiré.',
  gift_invalid: 'Code cadeau invalide ou déjà utilisé.',
  already_owned: 'Vous possédez déjà cette option.',
  auth_required: 'Connectez-vous pour continuer.',
  'permission denied for function': 'Connectez-vous pour continuer.',
  account_suspended: 'Votre compte est suspendu. Contactez le service client.',
  quest_not_completed: 'Terminez d’abord la quête.',
  tier_not_reached: 'Palier pas encore atteint.',
  already_claimed: 'Déjà réclamé.',
  already_boosted: 'Boost déjà utilisé aujourd’hui.',
  forbidden: 'Accès refusé.',
  cannot_target_super_admin: 'Impossible sur le compte super administrateur.',
  video_missing: 'Envoyez d’abord la vidéo et attendez la fin de l’encodage.',
  motif_required: 'Indiquez un motif.',
  locked_key: 'Ce paramètre ne se modifie qu’en SQL.',
  payment_provider_error: 'Le service de paiement ne répond pas. Réessayez.',
  nothing_to_claim: 'Rien à réclamer pour le moment.',
  login_required: 'Créez un compte ou connectez-vous pour continuer.',
  ad_reward_limit: 'Vous avez regardé toutes vos publicités récompensées du jour. Revenez dans 24 h.',
  boost_disabled: 'Option indisponible.',
  title_required: 'Indiquez un titre.',
  invalid_audience: 'Choisissez un public.',
  invalid_free: 'Épisodes gratuits : entre 0 et le nombre d’épisodes de la saison.',
  invalid_planned: 'Nombre d’épisodes invalide (au moins le nombre d’épisodes déjà créés).',
  invalid_price: 'Prix invalide.',
  vip_required: 'Réservé aux abonnés VIP.',
  episode_not_found: 'Épisode introuvable.',
  'Invalid login credentials': 'E-mail ou mot de passe incorrect.',
  'Email not confirmed': 'Confirmez d’abord votre adresse avec le lien reçu par e-mail.',
  'User already registered': 'Un compte existe déjà avec cet e-mail : connectez-vous.',
  'Password should be at least': 'Le mot de passe doit contenir au moins 8 caractères.',
  'should be different from the old password': 'Choisissez un mot de passe différent de l’ancien.',
  'For security purposes': 'Patientez une minute avant de réessayer.',
  'rate limit': 'Trop de tentatives, réessayez dans quelques minutes.',
  'Unable to validate email address': 'Adresse e-mail invalide.',
};

export function errorText(e: unknown): string {
  const msg = e instanceof Error ? e.message : typeof e === 'string' ? e : JSON.stringify(e);
  const key = Object.keys(ERRORS).find((k) => msg.includes(k));
  return tr(key ? ERRORS[key] : 'Une erreur est survenue. Réessayez.');
}
