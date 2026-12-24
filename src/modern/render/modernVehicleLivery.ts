// Kentora — Özgün araç giydirmeleri: mevcut otomobil karelerinin gövde rengi çalışma anında yeniden boyanır
// (polis: beyaz üst + lacivert alt + tepe lambası; taksi: sarı gövde + tavan tabelası). Ek görsel dosyası gerekmez.
import { Texture } from 'pixi.js';
import { modernTex } from './modernAssets';

type LiveryKind = 'police' | 'taxi';
type LiveryDir = 'ne' | 'se' | 'sw' | 'nw';

/** Otomobil karesinde tavan ortası (genişlik/yükseklik oranı). */
const ROOF: Record<LiveryDir, readonly [number, number]> = {
  ne: [0.55, 0.15],
  se: [0.375, 0.16],
  sw: [0.625, 0.16],
  nw: [0.45, 0.15],
};

let ready = false;

function paintBody(px: Uint8ClampedArray, w: number, h: number, kind: LiveryKind): void {
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (px[i + 3] < 24) continue;
      const r = px[i];
      const g = px[i + 1];
      const b = px[i + 2];
      const max = Math.max(r, g, b);
      // Gövde: belirgin mavi ve cam/lastik kadar koyu olmayan pikseller
      if (b - r < 14 || max < 62) continue;
      const lum = (r * 0.3 + g * 0.59 + b * 0.11) / 255;
      if (kind === 'taxi') {
        const l = Math.min(1.15, 0.34 + lum * 1.5);
        px[i] = 250 * l;
        px[i + 1] = 188 * l;
        px[i + 2] = 28 * l;
      } else if (y > h * 0.52) {
        const l = Math.min(1.2, 0.35 + lum * 1.6);
        px[i] = 34 * l;
        px[i + 1] = 70 * l;
        px[i + 2] = 158 * l;
      } else {
        const l = Math.min(1, 0.52 + lum * 1.15);
        px[i] = 240 * l;
        px[i + 1] = 244 * l;
        px[i + 2] = 250 * l;
      }
    }
  }
}

function drawRoof(ctx: CanvasRenderingContext2D, w: number, h: number, dir: LiveryDir, kind: LiveryKind): void {
  const [fx, fy] = ROOF[dir];
  const cx = fx * w;
  const cy = fy * h;
  // Aracın enine ekseni: SE/NW yönünde "/" , SW/NE yönünde "\"
  const slope = dir === 'se' || dir === 'nw' ? -0.5 : 0.5;
  const half = kind === 'taxi' ? 9 : 11;
  const bar = (x0: number, x1: number, top: string, side: string, height: number): void => {
    const y0 = cy + (x0 - cx) * slope;
    const y1 = cy + (x1 - cx) * slope;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.lineTo(x1, y1 - height);
    ctx.lineTo(x0, y0 - height);
    ctx.closePath();
    ctx.fillStyle = side;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x0, y0 - height);
    ctx.lineTo(x1, y1 - height);
    ctx.lineWidth = 2;
    ctx.strokeStyle = top;
    ctx.stroke();
  };
  if (kind === 'taxi') {
    bar(cx - half, cx + half, '#fffdf2', '#fff3b0', 8);
    ctx.fillStyle = '#23262e';
    // Dama şeridi: küçük ölçekte bile "taksi" okunur
    for (let k = 0; k < 4; k++) {
      const x = cx - half + 1.5 + k * 4.4;
      const y = cy + (x - cx) * slope;
      ctx.fillRect(x, y - (k % 2 === 0 ? 6.5 : 3.8), 2.8, 2.6);
    }
  } else {
    bar(cx - half, cx - 2, '#a9d2ff', '#2f7bff', 6);
    bar(cx - 2, cx + 2, '#ffffff', '#dfe6f2', 5);
    bar(cx + 2, cx + half, '#ffb3b3', '#f0384a', 6);
  }
}

/**
 * `veh_police_<yön>` ve `veh_taxi_<yön>` dokularını üretip ortak doku tablosuna ekler.
 * Temel otomobil kareleri henüz yüklenmediyse sessizce bekler (sonraki çağrıda tamamlanır).
 */
export function ensureLiveryTextures(): void {
  if (ready || typeof document === 'undefined') return;
  const dirs: LiveryDir[] = ['ne', 'se', 'sw', 'nw'];
  for (const dir of dirs) {
    const base = modernTex[`veh_car_${dir}`];
    if (!base || base === Texture.WHITE || base.width <= 2) return;
  }
  for (const dir of dirs) {
    const base = modernTex[`veh_car_${dir}`];
    const res = base.source.resource as CanvasImageSource;
    const w = base.source.pixelWidth;
    const h = base.source.pixelHeight;
    for (const kind of ['police', 'taxi'] as const) {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      try {
        ctx.drawImage(res, 0, 0, w, h);
        const img = ctx.getImageData(0, 0, w, h);
        paintBody(img.data, w, h, kind);
        ctx.putImageData(img, 0, 0);
      } catch {
        return; // Kaynak görsel okunamıyorsa yedek otomobil karesi kullanılır
      }
      drawRoof(ctx, w, h, dir, kind);
      const tex = Texture.from(canvas);
      tex.source.scaleMode = 'linear';
      modernTex[`veh_${kind}_${dir}`] = tex;
    }
  }
  ready = true;
}
