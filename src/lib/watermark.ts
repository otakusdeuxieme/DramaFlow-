import { inNativeApp, saveBlobNative } from './native';
/**
 * Crée une copie téléchargeable d’un épisode avec le filigrane flottant « Regardez sur Drama Flow ».
 * Le filigrane apparaît toutes les 30 s, 3 s au maximum, à tour de rôle en haut, en bas, à gauche puis à droite,
 * en blanc translucide avec un léger effet de flottement. Tout se fait dans le navigateur (aucun serveur vidéo) :
 * la préparation dure autant que l’épisode, page ouverte.
 */
export type BurnProgress = { done: number; total: number };

const EVERY = 30;      // secondes entre deux apparitions
const SHOW = 3;        // durée d’une apparition
const FIRST = 4;       // première apparition

export function downloadMime(): { mime: string; ext: string } {
  const candidates = [
    { mime: 'video/mp4;codecs=avc1.42E01F,mp4a.40.2', ext: 'mp4' },
    { mime: 'video/mp4', ext: 'mp4' },
    { mime: 'video/webm;codecs=vp9,opus', ext: 'webm' },
    { mime: 'video/webm;codecs=vp8,opus', ext: 'webm' },
    { mime: 'video/webm', ext: 'webm' },
  ];
  if (typeof MediaRecorder === 'undefined') throw new Error('Ce navigateur ne peut pas préparer le téléchargement : utilisez Google Chrome.');
  const ok = candidates.find((c) => MediaRecorder.isTypeSupported(c.mime));
  if (!ok) throw new Error('Ce navigateur ne peut pas préparer le téléchargement : utilisez Google Chrome.');
  return ok;
}

function loadLogo(): Promise<HTMLImageElement | null> {
  return new Promise((res) => {
    const img = new Image();
    img.onload = () => res(img); img.onerror = () => res(null);
    img.src = '/icon.svg?v=3';
  });
}

/** Dessine le filigrane si on est dans une fenêtre d’apparition. */
function drawMark(ctx: CanvasRenderingContext2D, w: number, h: number, t: number, logo: HTMLImageElement | null, site: string) {
  if (t < FIRST) return;
  const k = Math.floor((t - FIRST) / EVERY);
  const local = t - FIRST - k * EVERY;
  if (local > SHOW) return;
  const fade = Math.min(1, local / 0.4, (SHOW - local) / 0.4);
  const base = Math.min(w, h);
  const fs = Math.max(14, Math.round(base * 0.045));
  const line1 = 'Regardez sur Drama Flow';
  ctx.save();
  ctx.font = `700 ${fs}px system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
  const small = Math.round(fs * 0.62);
  const tw = Math.max(ctx.measureText(line1).width, (ctx.font = `500 ${small}px system-ui, sans-serif`, ctx.measureText(site).width));
  const logoS = logo ? Math.round(fs * 1.9) : 0;
  const boxW = logoS + (logo ? fs * 0.5 : 0) + tw;
  const boxH = Math.max(logoS, fs + small + 4);
  const m = base * 0.06;
  const pos = k % 4;                                   // 0 haut, 1 bas, 2 gauche, 3 droite
  let x = (w - boxW) / 2, y = m;
  if (pos === 1) y = h - m - boxH;
  if (pos === 2) { x = m; y = (h - boxH) / 2; }
  if (pos === 3) { x = w - m - boxW; y = (h - boxH) / 2; }
  // flottement : légère dérive et ondulation
  x += Math.sin(local * 2.1) * base * 0.012;
  y += Math.cos(local * 2.6) * base * 0.012 - local * base * 0.006;
  ctx.globalAlpha = 0.78 * fade;
  ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = fs * 0.35; ctx.shadowOffsetY = 1;
  if (logo) ctx.drawImage(logo, x, y + (boxH - logoS) / 2, logoS, logoS);
  const tx = x + logoS + (logo ? fs * 0.5 : 0);
  ctx.fillStyle = '#ffffff'; ctx.textBaseline = 'top';
  ctx.font = `700 ${fs}px system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
  ctx.fillText(line1, tx, y + (boxH - fs - small - 4) / 2);
  ctx.globalAlpha = 0.68 * fade;
  ctx.font = `500 ${small}px system-ui, sans-serif`;
  ctx.fillText(site, tx, y + (boxH - fs - small - 4) / 2 + fs + 4);
  ctx.restore();
}

export async function burnWatermark(src: string, onProgress: (p: BurnProgress) => void, signal?: AbortSignal): Promise<{ blob: Blob; ext: string }> {
  const { mime, ext } = downloadMime();
  const logo = await loadLogo();
  const site = location.host;
  const video = document.createElement('video');
  video.crossOrigin = 'anonymous'; video.playsInline = true; video.preload = 'auto'; video.src = src;
  await new Promise<void>((res, rej) => {
    video.onloadedmetadata = () => res();
    video.onerror = () => rej(new Error('Vidéo illisible pour la préparation.'));
  });
  const scale = Math.min(1, 1280 / Math.max(video.videoWidth, video.videoHeight));
  const w = Math.round((video.videoWidth * scale) / 2) * 2, h = Math.round((video.videoHeight * scale) / 2) * 2;
  const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Son : capté via Web Audio sans passer par le haut-parleur
  const ac = new AudioContext();
  const source = ac.createMediaElementSource(video);
  const dest = ac.createMediaStreamDestination();
  source.connect(dest);
  const stream = new MediaStream([...canvas.captureStream(30).getVideoTracks(), ...dest.stream.getAudioTracks()]);
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: Math.round(1_300_000 * (w * h) / (720 * 1280)) + 300_000 });
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };

  let stopped = false;
  const draw = () => {
    if (stopped) return;
    ctx.drawImage(video, 0, 0, w, h);
    drawMark(ctx, w, h, video.currentTime, logo, site);
    onProgress({ done: video.currentTime, total: video.duration || 0 });
    const v = video as HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number };
    if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(draw); else requestAnimationFrame(draw);
  };

  return new Promise((resolve, reject) => {
    const finish = (err?: Error) => {
      if (stopped) return; stopped = true;
      video.pause();
      rec.onstop = () => {
        void ac.close();
        stream.getTracks().forEach((tr) => tr.stop());
        video.removeAttribute('src'); video.load();
        if (err) reject(err); else resolve({ blob: new Blob(chunks, { type: mime.split(';')[0] }), ext });
      };
      if (rec.state !== 'inactive') rec.stop(); else rec.onstop?.(new Event('stop'));
    };
    signal?.addEventListener('abort', () => finish(new Error('Préparation annulée.')));
    video.onended = () => finish();
    video.onerror = () => finish(new Error('Lecture interrompue pendant la préparation.'));
    rec.start(1000);
    void ac.resume();
    video.play().then(draw).catch(() => finish(new Error('Impossible de lancer la préparation : touchez à nouveau « Télécharger ».')));
  });
}

/** Lance l’enregistrement du fichier sur l’appareil. */
export function saveBlob(blob: Blob, name: string) {
  if (inNativeApp()) { void saveBlobNative(blob, name); return; }   // application Android : galerie du téléphone
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
