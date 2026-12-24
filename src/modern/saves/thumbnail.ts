// Kentora — kayıt önizlemesi: tuvalin ortasından küçük bir JPEG üretir.
import type { Application } from 'pixi.js';

const W = 240;
const H = 135;

export function captureThumb(app: Application | undefined): string | undefined {
  const canvas = app?.canvas;
  if (!app || !canvas || typeof document === 'undefined' || document.visibilityState === 'hidden') return undefined;
  try {
    // WebGL arabelleği kare sonunda silinir: çizim ve kopyalama aynı görevde olmalı.
    app.renderer.render(app.stage);
    const out = document.createElement('canvas');
    out.width = W;
    out.height = H;
    const ctx = out.getContext('2d');
    if (!ctx || canvas.width < 2 || canvas.height < 2) return undefined;
    const scale = Math.max(W / canvas.width, H / canvas.height);
    const sw = W / scale;
    const sh = H / scale;
    ctx.drawImage(canvas, (canvas.width - sw) / 2, (canvas.height - sh) / 2, sw, sh, 0, 0, W, H);
    return out.toDataURL('image/jpeg', 0.72);
  } catch {
    return undefined;
  }
}
