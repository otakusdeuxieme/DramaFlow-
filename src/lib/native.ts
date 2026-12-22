// Pont avec l’application Android Drama Flow (WebView native). Sans effet dans un navigateur.
type Bridge = {
  share: (title: string, text: string, url: string) => void;
  saveChunk: (id: string, name: string, mime: string, base64: string, last: boolean) => void;
  version: () => string;
  openExternal?: (url: string) => void;
};
const bridge = (): Bridge | null => (window as unknown as { DFAndroid?: Bridge }).DFAndroid ?? null;

/** Ouverte dans l’application Android ? */
export const appVersion = (): string | null => { try { return bridge()?.version() ?? null; } catch { return null; } };
export const inNativeApp = () => !!bridge() || /DramaFlowApp\//.test(navigator.userAgent);

/** Partage natif (le WebView n’a pas navigator.share) : branché une fois au démarrage. */
export function initNative() {
  const b = bridge();
  if (!b || 'share' in navigator) return;
  Object.defineProperty(navigator, 'share', {
    configurable: true,
    value: (d: ShareData) => { b.share(d.title ?? '', d.text ?? '', d.url ?? ''); return Promise.resolve(); },
  });
}

/** Enregistre un fichier créé dans la page (Blob) dans la galerie du téléphone, par morceaux. */
export async function saveBlobNative(blob: Blob, name: string): Promise<boolean> {
  const b = bridge();
  if (!b) return false;
  const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const CHUNK = 768 * 1024;                                    // multiple de 3 : morceaux base64 indépendants
  for (let off = 0; off < blob.size || off === 0; off += CHUNK) {
    const part = new Uint8Array(await blob.slice(off, off + CHUNK).arrayBuffer());
    let bin = '';
    for (let i = 0; i < part.length; i += 0x8000) bin += String.fromCharCode(...part.subarray(i, i + 0x8000));
    b.saveChunk(id, name, blob.type || 'video/mp4', btoa(bin), off + CHUNK >= blob.size);
    if (blob.size === 0) break;
  }
  return true;
}

/** Ouvre une adresse dans le navigateur du téléphone (connexion Google depuis l’application). */
export function openExternal(url: string): boolean {
  const b = bridge();
  if (!b?.openExternal) return false;
  b.openExternal(url);
  return true;
}
