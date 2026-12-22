import { callFn, supabase } from './supabase';
import { uploadFile } from './upload';

/** Capture une image de la vidéo (vers 10 % de la durée, entre 1 et 8 s) et renvoie un JPEG + la durée. */
export function grabFrame(source: File | string): Promise<{ blob: Blob; duration: number }> {
  return new Promise((resolve, reject) => {
    const v = document.createElement('video');
    const url = typeof source === 'string' ? source : URL.createObjectURL(source);
    const done = (fn: () => void) => { clearTimeout(timer); fn(); if (typeof source !== 'string') URL.revokeObjectURL(url); v.removeAttribute('src'); v.load(); };
    const timer = setTimeout(() => done(() => reject(new Error('Miniature : la vidéo ne répond pas.'))), 30000);
    v.muted = true; v.playsInline = true; v.preload = 'auto';
    if (typeof source === 'string') v.crossOrigin = 'anonymous';
    v.onloadedmetadata = () => { v.currentTime = Math.min(8, Math.max(1, (v.duration || 10) * 0.1)); };
    v.onseeked = () => {
      const w = v.videoWidth, h = v.videoHeight;
      if (!w || !h) { done(() => reject(new Error('Miniature : image vide.'))); return; }
      // Miniature verticale 9:16 : recadrage centré si la vidéo est horizontale
      const outH = 640, outW = 360;
      const c = document.createElement('canvas'); c.width = outW; c.height = outH;
      const scale = Math.max(outW / w, outH / h);
      const sw = outW / scale, sh = outH / scale;
      c.getContext('2d')!.drawImage(v, (w - sw) / 2, (h - sh) / 2, sw, sh, 0, 0, outW, outH);
      const duration = Math.round(v.duration || 0);
      c.toBlob((b) => done(() => (b ? resolve({ blob: b, duration }) : reject(new Error('Miniature : capture impossible.')))), 'image/jpeg', 0.82);
    };
    v.onerror = () => done(() => reject(new Error('Miniature : lecture de la vidéo impossible.')));
    v.src = url;
  });
}

/** Crée et enregistre la miniature (et la durée si absente) d’un épisode à partir de sa vidéo. */
export async function autoThumb(episodeId: string, source?: File, opts: { keepThumb?: boolean } = {}): Promise<string | null> {
  let src: File | string | undefined = source;
  if (!src) {
    const r = await callFn<{ url?: string }>('playback', { episodeId });
    if (!r.ok || !r.data.url) throw new Error('Miniature : vidéo introuvable.');
    src = r.data.url;
  }
  const { blob, duration } = await grabFrame(src);
  const { data: ep } = await supabase.from('episodes').select('thumbnail_url, duration_seconds').eq('id', episodeId).single();
  const patch: Record<string, unknown> = {};
  let url: string | null = ep?.thumbnail_url ?? null;
  if (!(opts.keepThumb && url)) {
    const path = `episodes/${episodeId}/auto-${Date.now()}.jpg`;
    await uploadFile('media', path, new File([blob], 'thumb.jpg', { type: 'image/jpeg' }));
    url = supabase.storage.from('media').getPublicUrl(path).data.publicUrl;
    patch.thumbnail_url = url;
  }
  if (duration > 0 && !ep?.duration_seconds) patch.duration_seconds = duration;
  if (Object.keys(patch).length) {
    const { error } = await supabase.from('episodes').update(patch).eq('id', episodeId);
    if (error) throw error;
  }
  return url;
}
