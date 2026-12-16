import { supabase } from './supabase';

/** Identifiant anonyme et stable de l’appareil, utilisé pour compter les visiteurs uniques. */
export function visitorId(): string {
  try {
    let id = localStorage.getItem('df-visitor');
    if (!id) { id = crypto.randomUUID(); localStorage.setItem('df-visitor', id); }
    return id;
  } catch {
    return 'sans-stockage-' + Math.random().toString(36).slice(2, 12);
  }
}

let last = 0;
/** Enregistre une page vue (au plus une fois toutes les 15 s). */
export function trackVisit() {
  const now = Date.now();
  if (now - last < 15_000) return;
  last = now;
  void supabase.rpc('track_visit', { p_visitor: visitorId() }).then();
}
