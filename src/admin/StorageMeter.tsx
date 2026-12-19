import { rpc } from '../lib/supabase';
import { useAsync } from './ui';

export type StorageUsage = {
  quota_bytes: number; used_bytes: number; db_bytes: number;
  buckets: { bucket: string; files: number; bytes: number }[];
  videos_supabase: number; videos_bunny: number;
};

const BUCKET: Record<string, string> = { videos: 'Vidéos', media: 'Images', avatars: 'Photos de profil', ads: 'Publicités' };
export const mo = (b: number) => (b >= 1073741824 ? `${(b / 1073741824).toFixed(2)} Go` : `${Math.round(b / 1048576)} Mo`);

export function useStorage(deps: unknown[] = []) {
  return useAsync(() => rpc<StorageUsage>('admin_storage_usage'), deps);
}

/** Espace de fichiers Supabase : utilisé / restant sur le forfait, détail par dossier. */
export function StorageMeter({ data, compact = false }: { data?: StorageUsage | null; compact?: boolean }) {
  if (!data) return <p className="muted small">Espace Supabase : calcul…</p>;
  const left = Math.max(0, data.quota_bytes - data.used_bytes);
  const pct = Math.min(100, Math.round((data.used_bytes / Math.max(1, data.quota_bytes)) * 100));
  const tone = pct >= 90 ? 'bad' : pct >= 70 ? 'warn' : 'good';
  return (
    <div className={`storage-meter ${tone}`}>
      <div className="storage-head">
        <b>Espace Supabase : {mo(left)} restants</b>
        <small className="muted">{mo(data.used_bytes)} utilisés sur {mo(data.quota_bytes)} ({pct} %)</small>
      </div>
      <div className="storage-bar" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}><i style={{ width: `${pct}%` }} /></div>
      {!compact && <>
        <p className="muted small">
          {data.buckets.map((b) => `${BUCKET[b.bucket] ?? b.bucket} ${mo(b.bytes)} (${b.files})`).join(' · ') || 'Aucun fichier'}
          {' · '}Base de données {mo(data.db_bytes)}
        </p>
        <p className="muted small">Vidéos d’épisodes : {data.videos_supabase} sur Supabase · {data.videos_bunny} sur Bunny Stream</p>
      </>}
      {pct >= 90 && <p className="error small">Espace presque plein : publiez les prochaines vidéos sur Bunny Stream.</p>}
    </div>
  );
}
