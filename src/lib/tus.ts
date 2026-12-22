// Envoi « reprenable » (protocole TUS) directement vers Bunny Stream, par morceaux, avec progression.
// Permet d’envoyer des films de plusieurs Go sans passer par notre serveur.
export type TusAuth = { guid: string; libraryId: string; expire: number; signature: string; endpoint: string };

const CHUNK = 16 * 1024 * 1024;

function patch(url: string, blob: Blob, offset: number, headers: Record<string, string>, onChunk: (sent: number) => void) {
  return new Promise<number>((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('PATCH', url);
    for (const [k, v] of Object.entries(headers)) x.setRequestHeader(k, v);
    x.setRequestHeader('Content-Type', 'application/offset+octet-stream');
    x.setRequestHeader('Upload-Offset', String(offset));
    x.upload.onprogress = (e) => onChunk(e.loaded);
    x.onload = () => (x.status === 204 ? resolve(Number(x.getResponseHeader('Upload-Offset') ?? offset + blob.size)) : reject(new Error(`envoi_${x.status}`)));
    x.onerror = () => reject(new Error('envoi_reseau'));
    x.send(blob);
  });
}

export async function tusUpload(file: File, a: TusAuth, onProgress: (p: number) => void) {
  const auth = {
    AuthorizationSignature: a.signature, AuthorizationExpire: String(a.expire), VideoId: a.guid, LibraryId: a.libraryId, 'Tus-Resumable': '1.0.0',
  };
  const b64 = (s: string) => btoa(unescape(encodeURIComponent(s)));
  const created = await fetch(a.endpoint, {
    method: 'POST',
    headers: { ...auth, 'Upload-Length': String(file.size), 'Upload-Metadata': `filetype ${b64(file.type || 'video/mp4')},title ${b64(file.name)}` },
  });
  if (created.status !== 201) throw new Error(`creation_${created.status}`);
  const loc = created.headers.get('Location');
  if (!loc) throw new Error('creation_sans_adresse');
  const url = new URL(loc, a.endpoint).toString();
  let offset = 0;
  while (offset < file.size) {
    const end = Math.min(offset + CHUNK, file.size);
    let tries = 0;
    for (;;) {
      try {
        const start = offset;
        offset = await patch(url, file.slice(start, end), start, auth, (sent) => onProgress(Math.round(((start + sent) / file.size) * 100)));
        break;
      } catch (e) {
        if (++tries >= 4) throw e;                       // coupure : on réessaie le morceau jusqu’à 3 fois
        await new Promise((r) => setTimeout(r, 2000 * tries));
      }
    }
  }
  onProgress(100);
}
