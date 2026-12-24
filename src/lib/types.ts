export type Profile = {
  id: string; email: string | null; phone: string | null; display_name: string | null; avatar_url: string | null;
  status: 'active' | 'suspended'; theme: 'dark' | 'light' | 'system'; data_saver: boolean;
  favorite_categories: string[]; locale?: string; coin_balance: number; lifetime_ad_free: boolean; referral_code: string;
  created_at: string;
};
export type Subscription = {
  plan: 'daily' | 'weekly' | 'monthly' | 'yearly'; status: 'active' | 'expired'; auto_renew: boolean;
  current_period_end: string;
};
export type Drama = {
  id: string; slug: string; title: string; synopsis: string | null; cover_url: string | null; banner_url: string | null;
  audio: string; format?: 'drama' | 'film' | 'oneshot'; language?: 'fr' | 'en' | 'es' | 'ar' | 'zh' | 'ko' | 'ja'; categories: string[]; badge: string | null; subscribers_only: boolean; status: string;
  release_at: string | null; total_episodes: number; views_count: number; likes_count: number; follows_count: number;
  trending_score: number; created_at: string;
  film_price_fcfa?: number | null; film_price_coins?: number | null; film_preview?: boolean;
};
export type Season = {
  id: string; drama_id: string; number: number; title: string; cover_url: string | null; synopsis: string | null;
  planned_episodes: number; free_episodes: number;
};
export type Episode = {
  id: string; season_id: string; drama_id: string; number: number; title: string | null; synopsis: string | null;
  thumbnail_url: string | null; duration_seconds: number | null; coin_price: number; publish_at: string | null;
  early_access_until: string | null; views_count: number; likes_count: number; comments_count: number;
};
export type Product = {
  sku: string; kind: 'subscription' | 'lifetime_ad_free' | 'coins' | 'gift'; label: string; description: string | null;
  price_fcfa: number; compare_at_fcfa: number | null; coins: number; plan: string | null; duration_days: number | null;
  highlight: boolean; active: boolean; sort: number;
  next_price_fcfa: number | null; next_price_at: string | null; promo_label: string | null;
};
export type Access = {
  allowed: boolean; reason?: string | null; is_admin?: boolean; price: number; balance: number;
  ad_unlock_limit: number; ad_unlocks_left: number; max_quality: number; show_ads: boolean; resume_at: number;
  url?: string; watermark?: string; is_guest?: boolean;
  /** Aperçu gratuit d’un film payant : lecture limitée à preview_seconds. */
  preview?: boolean; preview_seconds?: number;
  film?: { drama_id: string; title: string; price_fcfa: number | null; price_coins: number | null; credits: number } | null;
};
export type PublicConfig = {
  checkin_rewards: number[]; checkin_window_hours: number; checkin_reset_hours: number; ad_unlock_limit: number;
  ad_unlock_min_seconds: number; ad_reward_min_seconds: number; ad_reward_coins: number; ad_reward_limit: number;
  checkin_boost_enabled: boolean; ad_unlock_ads: number; guest_coins: number; signup_bonus: number; invite_reward: number; house_ad_url: string; vapid_public_key: string; video_max_mb: number;
  maintenance_mode: boolean; reservation_reward: number; welcome_bonus: number;
};

/** Colonnes d’épisode lisibles par les membres (video_id n’est jamais exposé : ne pas utiliser select('*')). */
export const EPISODE_COLS = 'id, season_id, drama_id, number, title, synopsis, thumbnail_url, duration_seconds, '
  + 'coin_price, publish_at, early_access_until, views_count, likes_count, comments_count';
