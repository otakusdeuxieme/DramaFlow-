import { useEffect, useRef } from 'react';

const BAD = /impossible|erreur|échec|refus|introuvable|insuffisant|trop |expir|invalide|interdit|coupée|lente|error|failed|not enough|limit/i;

/** Notification Drama Flow : logo, message, croix de fermeture, disparaît seule après quelques secondes. */
export function Toast({ msg, onClose, ms = 5000 }: { msg: string | null; onClose: () => void; ms?: number }) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => close.current(), ms);
    return () => clearTimeout(t);
  }, [msg, ms]);
  if (!msg) return null;
  const bad = !msg.startsWith('✓') && BAD.test(msg);
  return (
    <div className={`df-toast ${bad ? 'bad' : ''}`} role="status" aria-live="polite">
      <img src="/icon.svg?v=3" alt="" className="df-toast-logo" />
      <p>{msg.replace(/^✓\s*/, '')}</p>
      <button className="df-toast-x" onClick={onClose} aria-label="Fermer">×</button>
    </div>
  );
}
