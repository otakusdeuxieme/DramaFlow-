import { supabase } from './supabase';

/** Envoie une image dans le stockage public et renvoie son URL. */
export async function uploadImage(bucket: 'media' | 'avatars', folder: string, file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Choisissez une image.');
  if (file.size > 5 * 1024 * 1024) throw new Error('Image trop lourde (5 Mo maximum).');
  const ext = file.name.split('.').pop()?.toLowerCase() ?? 'jpg';
  const path = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error } = await supabase.storage.from(bucket).upload(path, file, { cacheControl: '31536000', upsert: false });
  if (error) throw error;
  return supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl;
}
