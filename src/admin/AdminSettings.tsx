import { useEffect, useState } from 'react';
import { errorText, rpc, supabase } from '../lib/supabase';
import { dateTimeFr } from '../lib/format';
import { Notice, Pager, Panel, useAsync } from './ui';

type Cfg = { key: string; value: unknown; description: string | null; updated_at: string };
type Audit = { id: number; actor: string | null; action: string; target: string | null; details: unknown; created_at: string };
const LOCKED = ['super_admin_email', 'require_mfa'];

export default function AdminSettings() {
  const cfg = useAsync(async () => ((await supabase.from('app_config').select('*').order('key')).data ?? []) as Cfg[], []);
  const [offset, setOffset] = useState(0);
  const audit = useAsync(async () => {
    const r = await supabase.from('audit_log').select('*', { count: 'exact' }).order('created_at', { ascending: false }).range(offset, offset + 49);
    return { rows: (r.data ?? []) as Audit[], total: r.count ?? 0 };
  }, [offset]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [b, setB] = useState({ title: '', body: '', link: '' });
  const [msg, setMsg] = useState<string | null>(null);
  const [rebuilding, setRebuilding] = useState(false);

  const save = async (key: string) => {
    try { await rpc('admin_update_config', { p_key: key, p_value: JSON.parse(drafts[key]) }); setMsg('Paramètre enregistré'); setDrafts((d) => { const n = { ...d }; delete n[key]; return n; }); void cfg.reload(); }
    catch (e) { setMsg(e instanceof SyntaxError ? 'Valeur invalide (format JSON : nombre, true/false, "texte" ou [liste]).' : errorText(e)); }
  };

  return (
    <div className="admin-page">
      <header className="admin-head"><h1>Paramètres et journal</h1></header>
      <Notice msg={msg} onClose={() => setMsg(null)} />

      <Panel title="Règles de la plateforme">
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Paramètre</th><th>Valeur</th><th></th></tr></thead>
            <tbody>
              {(cfg.data ?? []).map((c) => {
                const v = drafts[c.key] ?? JSON.stringify(c.value);
                return (
                  <tr key={c.key}>
                    <td><b>{c.description ?? c.key}</b><br /><code className="muted">{c.key}</code></td>
                    <td>{LOCKED.includes(c.key) ? <code>{JSON.stringify(c.value)}</code> : <input value={v} onChange={(e) => setDrafts({ ...drafts, [c.key]: e.target.value })} />}</td>
                    <td>{LOCKED.includes(c.key) ? <small className="muted">SQL uniquement</small>
                      : <button className="btn-small" disabled={drafts[c.key] === undefined} onClick={() => void save(c.key)}>Enregistrer</button>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>

      <AndroidKeyPanel />

      <MfaPanel required={(cfg.data ?? []).find((c) => c.key === 'require_mfa')?.value === true} onChange={() => void cfg.reload()} />

      <Panel title="Message à tous les membres">
        <div className="form-grid">
          <label>Titre<input value={b.title} onChange={(e) => setB({ ...b, title: e.target.value })} /></label>
          <label>Lien (facultatif)<input value={b.link} onChange={(e) => setB({ ...b, link: e.target.value })} /></label>
          <label className="full">Message<textarea rows={2} value={b.body} onChange={(e) => setB({ ...b, body: e.target.value })} /></label>
        </div>
        <button className="btn-primary" disabled={!b.title.trim()} onClick={async () => {
          try { await rpc('admin_broadcast', { p_title: b.title, p_body: b.body, p_link: b.link || null }); setB({ title: '', body: '', link: '' }); setMsg('Message envoyé'); }
          catch (e) { setMsg(errorText(e)); }
        }}>Envoyer</button>
      </Panel>

      <Panel title="Statistiques">
        <p className="muted small">Les statistiques du jour sont recalculées toutes les 10 minutes. Ce bouton reconstruit tout l’historique depuis la création.</p>
        <button className="btn-secondary" disabled={rebuilding} onClick={async () => {
          setRebuilding(true);
          try { const n = await rpc<number>('admin_rebuild_stats'); setMsg(`${n} jours recalculés`); } catch (e) { setMsg(errorText(e)); }
          setRebuilding(false);
        }}>{rebuilding ? 'Calcul en cours…' : 'Recalculer tout l’historique'}</button>
      </Panel>

      <Panel title="Journal des actions administrateur">
        <table className="table">
          <thead><tr><th>Date</th><th>Action</th><th>Cible</th><th>Détails</th></tr></thead>
          <tbody>
            {(audit.data?.rows ?? []).map((a) => (
              <tr key={a.id}><td>{dateTimeFr(a.created_at)}</td><td>{a.action}</td><td><small>{a.target}</small></td><td><small>{a.details ? JSON.stringify(a.details) : ''}</small></td></tr>
            ))}
          </tbody>
        </table>
        {audit.data && <Pager total={audit.data.total} limit={50} offset={offset} onChange={setOffset} />}
      </Panel>
    </div>
  );
}

/** Double authentification du super admin : application Google Authenticator, Authy, etc. */
function MfaPanel({ required, onChange }: { required: boolean; onChange: () => void }) {
  const [factor, setFactor] = useState<{ id: string; verified: boolean } | null | undefined>(undefined);
  const [enroll, setEnroll] = useState<{ id: string; qr: string; secret: string } | null>(null);
  const [code, setCode] = useState('');
  const [msg, setMsg] = useState<string | null>(null);

  const load = async () => {
    const { data } = await supabase.auth.mfa.listFactors();
    const v = data?.totp?.[0];
    setFactor(v ? { id: v.id, verified: true } : null);
  };
  useEffect(() => { void load(); }, []);

  const start = async () => {
    setMsg(null);
    // Nettoie les essais non terminés, puis crée un nouveau code QR
    const { data: all } = await supabase.auth.mfa.listFactors();
    for (const f of all?.all ?? []) if (f.status !== 'verified') await supabase.auth.mfa.unenroll({ factorId: f.id });
    const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: `Drama Flow ${Date.now()}` });
    if (error || !data) { setMsg(errorText(error)); return; }
    setEnroll({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
  };
  const verify = async () => {
    if (!enroll) return;
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: enroll.id, code });
    if (error) { setMsg('Code incorrect, réessayez.'); return; }
    setEnroll(null); setCode(''); await load();
    setMsg('Application reliée. Vous pouvez maintenant exiger la double authentification.');
  };
  const setRequired = async (on: boolean) => {
    try { await rpc('admin_set_require_mfa', { p_on: on }); onChange(); setMsg(on ? 'Double authentification exigée pour l’admin.' : 'Double authentification désactivée.'); }
    catch (e) {
      const m = e instanceof Error ? e.message : '';
      setMsg(m.includes('mfa_verify_first') ? 'Déconnectez-vous puis reconnectez-vous en saisissant votre code, et réessayez.' : errorText(e));
    }
  };

  return (
    <Panel title="Double authentification (admin)">
      <Notice msg={msg} onClose={() => setMsg(null)} />
      <p>État : <b>{required ? 'exigée ✓' : 'non exigée'}</b>{factor ? ' · application reliée' : ''}</p>
      {factor === null && !enroll && <button className="btn-primary" onClick={() => void start()}>Relier une application d’authentification</button>}
      {enroll && (
        <div className="mfa-enroll">
          <p>1. Dans Google Authenticator (ou Authy), ajoutez un compte en scannant ce code, ou saisissez la clé.</p>
          <img src={enroll.qr} alt="Code QR" width={180} height={180} style={{ background: '#fff', padding: 8, borderRadius: 8 }} />
          <p><code>{enroll.secret}</code></p>
          <p>2. Saisissez le code à 6 chiffres affiché par l’application.</p>
          <input className="otp" inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
          <button className="btn-primary" disabled={code.length !== 6} onClick={() => void verify()}>Valider</button>
        </div>
      )}
      {factor && !required && <button className="btn-primary" onClick={() => void setRequired(true)}>Exiger la double authentification</button>}
      {factor && required && <button className="btn-outline" onClick={() => void setRequired(false)}>Ne plus l’exiger</button>}
      <p className="muted small">Une fois exigée, l’accès à l’admin demande le code de l’application à chaque connexion. Gardez la clé ci-dessus en lieu sûr : sans elle, un téléphone perdu bloque l’accès (réouverture possible par la base).</p>
    </Panel>
  );
}

/** Sauvegarde de la clé de signature de l’application Android (à garder hors ligne, en double). */
function AndroidKeyPanel() {
  const [msg, setMsg] = useState<string | null>(null);
  const save = async () => {
    if (!confirm('Cette clé permet de publier des mises à jour de l’application. Enregistrez-la sur Google Drive ET sur une clé USB, et ne la partagez avec personne. Continuer ?')) return;
    try {
      const k = await rpc<{ keystore: string; password: string; alias: string; package: string }>('admin_android_key');
      const bin = Uint8Array.from(atob(k.keystore), (c) => c.charCodeAt(0));
      const dl = (data: BlobPart, name: string, type: string) => {
        const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type })); a.download = name;
        document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      };
      dl(bin, 'dramaflow-cle-android.p12', 'application/x-pkcs12');
      dl(`Clé de signature de l’application Android Drama Flow\n\nFichier : dramaflow-cle-android.p12 (format PKCS12)\nAlias : ${k.alias}\nMot de passe (fichier et clé) : ${k.password}\nIdentifiant de l’application : ${k.package}\n\nVersion texte (base64) du fichier, pour les secrets GitHub ANDROID_KEYSTORE_BASE64 :\n${k.keystore}\n\nÀ GARDER EN DEUX ENDROITS (Google Drive + clé USB). Sans cette clé, plus aucune mise à jour de l’application n’est possible.\n`,
        'dramaflow-cle-android-infos.txt', 'text/plain');
      setMsg('Sauvegarde téléchargée : 2 fichiers. Rangez-les en lieu sûr, puis supprimez-les du dossier Téléchargements.');
    } catch (e) { setMsg(errorText(e)); }
  };
  return (
    <Panel title="Clé de l’application Android">
      <Notice msg={msg} onClose={() => setMsg(null)} />
      <p className="muted small">Cette clé signe chaque version de l’application. Elle est conservée sur le serveur, mais gardez-en une copie
        hors ligne (Google Drive + clé USB) : sans elle, plus aucune mise à jour ne s’installerait chez les membres.</p>
      <button className="btn-outline" onClick={() => void save()}>Télécharger la sauvegarde de la clé</button>
    </Panel>
  );
}
