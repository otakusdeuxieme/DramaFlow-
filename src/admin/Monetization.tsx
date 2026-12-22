import { useState } from 'react';
import { errorText, supabase } from '../lib/supabase';
import { dateFr, fcfa } from '../lib/format';
import { Notice, Panel, useAsync } from './ui';
import type { Product } from '../lib/types';

type Promo = { code: string; percent_off: number; skus: string[]; max_uses: number | null; used_count: number; expires_at: string | null; active: boolean };

export default function Monetization() {
  const products = useAsync(async () => ((await supabase.from('products').select('*').neq('kind', 'film').order('sort')).data ?? []) as Product[], []);
  const promos = useAsync(async () => ((await supabase.from('promo_codes').select('*').order('created_at', { ascending: false })).data ?? []) as Promo[], []);
  const [edits, setEdits] = useState<Record<string, Partial<Product>>>({});
  const [promo, setPromo] = useState({ code: '', percent_off: 10, skus: '', max_uses: '', expires_at: '' });
  const [msg, setMsg] = useState<string | null>(null);

  const edit = (sku: string, patch: Partial<Product>) => setEdits((e) => ({ ...e, [sku]: { ...e[sku], ...patch } }));
  const save = async (sku: string) => {
    const { error } = await supabase.from('products').update(edits[sku]).eq('sku', sku);
    setMsg(error ? errorText(error.message) : 'Produit mis à jour'); setEdits((e) => ({ ...e, [sku]: {} })); void products.reload();
  };
  const addPromo = async () => {
    const { error } = await supabase.from('promo_codes').insert({
      code: promo.code.trim().toUpperCase(), percent_off: Number(promo.percent_off),
      skus: promo.skus ? promo.skus.split(',').map((s) => s.trim()) : [],
      max_uses: promo.max_uses ? Number(promo.max_uses) : null, expires_at: promo.expires_at ? new Date(promo.expires_at).toISOString() : null,
    });
    setMsg(error ? errorText(error.message) : 'Code créé'); void promos.reload();
  };

  return (
    <div className="admin-page">
      <header className="admin-head"><h1>Prix et promotions</h1></header>
      <Notice msg={msg} onClose={() => setMsg(null)} />
      <Panel title="Produits (prix en FCFA)">
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>SKU</th><th>Libellé</th><th>Prix</th><th>Prix barré</th><th>Nouveau prix</th><th>À partir du</th><th>Pièces</th><th>Jours</th><th>Mis en avant</th><th>Actif</th><th></th></tr></thead>
            <tbody>
              {(products.data ?? []).map((p) => {
                const v = { ...p, ...edits[p.sku] };
                return (
                  <tr key={p.sku}>
                    <td><code>{p.sku}</code></td>
                    <td><input value={v.label} onChange={(e) => edit(p.sku, { label: e.target.value })} /></td>
                    <td><input type="number" value={v.price_fcfa} onChange={(e) => edit(p.sku, { price_fcfa: Number(e.target.value) })} /></td>
                    <td><input type="number" value={v.compare_at_fcfa ?? ''} onChange={(e) => edit(p.sku, { compare_at_fcfa: e.target.value ? Number(e.target.value) : null })} /></td>
                    <td><input type="number" value={v.next_price_fcfa ?? ''} onChange={(e) => edit(p.sku, { next_price_fcfa: e.target.value ? Number(e.target.value) : null })} /></td>
                    <td><input type="date" value={v.next_price_at ? v.next_price_at.slice(0, 10) : ''} onChange={(e) => edit(p.sku, { next_price_at: e.target.value ? new Date(e.target.value + 'T00:00:00Z').toISOString() : null })} /></td>
                    <td>{p.kind === 'coins' ? <input type="number" value={v.coins} onChange={(e) => edit(p.sku, { coins: Number(e.target.value) })} /> : '—'}</td>
                    <td>{p.duration_days ? <input type="number" value={v.duration_days ?? ''} onChange={(e) => edit(p.sku, { duration_days: Number(e.target.value) })} /> : '—'}</td>
                    <td><input type="checkbox" checked={v.highlight} onChange={(e) => edit(p.sku, { highlight: e.target.checked })} /></td>
                    <td><input type="checkbox" checked={v.active} onChange={(e) => edit(p.sku, { active: e.target.checked })} /></td>
                    <td><button className="btn-small" disabled={!edits[p.sku] || !Object.keys(edits[p.sku]).length} onClick={() => void save(p.sku)}>Enregistrer</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="muted small">« Nouveau prix » + « À partir du » : le prix change tout seul à cette date (fin de la promo de fin d’année : 10 janvier). Un prix modifié directement s’applique aux commandes suivantes. Exemple actuel : hebdo {fcfa(products.data?.find((p) => p.sku === 'sub_weekly')?.price_fcfa)}.</p>
      </Panel>
      <Panel title="Codes promo">
        <div className="form-grid">
          <label>Code<input value={promo.code} onChange={(e) => setPromo({ ...promo, code: e.target.value })} /></label>
          <label>Réduction %<input type="number" min={1} max={90} value={promo.percent_off} onChange={(e) => setPromo({ ...promo, percent_off: Number(e.target.value) })} /></label>
          <label>Produits (SKU séparés par des virgules, vide = tous)<input value={promo.skus} onChange={(e) => setPromo({ ...promo, skus: e.target.value })} /></label>
          <label>Utilisations max<input type="number" value={promo.max_uses} onChange={(e) => setPromo({ ...promo, max_uses: e.target.value })} /></label>
          <label>Expire le<input type="datetime-local" value={promo.expires_at} onChange={(e) => setPromo({ ...promo, expires_at: e.target.value })} /></label>
        </div>
        <button className="btn-primary" disabled={!promo.code.trim()} onClick={addPromo}>Créer le code</button>
        <table className="table">
          <thead><tr><th>Code</th><th>Réduction</th><th>Produits</th><th>Utilisé</th><th>Expire</th><th>Actif</th></tr></thead>
          <tbody>
            {(promos.data ?? []).map((p) => (
              <tr key={p.code}>
                <td><code>{p.code}</code></td><td>-{p.percent_off} %</td><td>{p.skus.join(', ') || 'Tous'}</td>
                <td>{p.used_count}{p.max_uses ? ` / ${p.max_uses}` : ''}</td><td>{dateFr(p.expires_at)}</td>
                <td><input type="checkbox" checked={p.active} onChange={async (e) => { await supabase.from('promo_codes').update({ active: e.target.checked }).eq('code', p.code); void promos.reload(); }} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
    </div>
  );
}
