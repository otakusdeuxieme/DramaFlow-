import { supabase, SUPABASE_ANON, SUPABASE_URL } from './supabase';

/** Envoie un fichier dans le stockage avec suivi de la progression ; message clair en cas d’échec réseau. */
export async function uploadFile(bucket: string, path: string, file: File, onProgress?: (pct: number) => void): Promise<void> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Session expirée : reconnectez-vous.');
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${SUPABASE_URL}/storage/v1/object/${bucket}/${path.split('/').map(encodeURIComponent).join('/')}`);
    xhr.setRequestHeader('authorization', `Bearer ${session.access_token}`);
    xhr.setRequestHeader('apikey', SUPABASE_ANON);
    xhr.setRequestHeader('content-type', file.type || 'application/octet-stream');
    xhr.timeout = 30 * 60 * 1000;
    let last = Date.now();
    const watchdog = setInterval(() => {                       // plus aucun octet envoyé depuis 90 s
      if (Date.now() - last > 90_000) { xhr.abort(); reject(new Error('Connexion trop lente ou coupée : l’envoi s’est arrêté. Passez en Wi-Fi puis réessayez.')); }
    }, 5000);
    xhr.upload.onprogress = (e) => { last = Date.now(); if (e.lengthComputable) onProgress?.(Math.round((e.loaded / e.total) * 100)); };
    xhr.onload = () => {
      clearInterval(watchdog);
      if (xhr.status >= 200 && xhr.status < 300) return resolve();
      let m = '';
      try { m = JSON.parse(xhr.responseText).message ?? ''; } catch { /* réponse non JSON */ }
      reject(new Error(/exceeded|too large|maximum/i.test(m) ? 'Fichier trop lourd pour le stockage (50 Mo maximum).'
        : `Envoi refusé (${xhr.status}) ${m}`.trim()));
    };
    xhr.onerror = () => { clearInterval(watchdog); reject(new Error('Envoi impossible : réseau coupé ou navigateur bloquant l’envoi. Réessayez en Wi-Fi, de préférence dans Google Chrome.')); };
    xhr.ontimeout = () => { clearInterval(watchdog); reject(new Error('Envoi trop long : réessayez en Wi-Fi.')); };
    xhr.send(file);
  });
}

/** Envoie une image dans le stockage public et renvoie son URL. */
export async function uploadImage(bucket: 'media' | 'avatars', folder: string, file: File, onProgress?: (pct: number) => void): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Choisissez une image.');
  if (file.size > 5 * 1024 * 1024) throw new Error('Image trop lourde (5 Mo maximum).');
  const ext = (file.name.split('.').pop()?.toLowerCase() ?? 'jpg').replace(/[^a-z0-9]/g, '') || 'jpg';
  const path = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  await uploadFile(bucket, path, file, onProgress);
  return supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl;
}
