// Kentora — mini harita: kuşbakışı şehir, ekranda görünen alanın çerçevesi, tıkla/sürükle ile gezinme.

import { useEffect, useRef } from 'preact/hooks';
import { t } from '../i18n/i18n';
import { modernCtl } from '../modernController';
import { minimapSignature, paintMinimap } from '../render/minimap';
import { withShortcut } from '../shortcuts';
import './minimap.css';

/** Şehir değişikliği denetim aralığı (ms). */
const REFRESH_MS = 500;
const MAX_SIZE = 184;
const MIN_SIZE = 96;
const GAP = 8;
/** Mini haritayla aynı sütuna girebilen paneller (katman açıklaması hariç: o mini haritanın üstüne taşınır). */
const OBSTACLES =
  '.mod-topbar, .mod-top-banner-stack > *, .mod-inspector, .mod-drawer, .mod-follow-card, .mod-dock, .mod-subtray, .mod-overlay-pop, .tch-bar';

export function MinimapButton() {
  return (
    <button
      type="button"
      class={'mod-qbtn' + (modernCtl.minimapOpen ? ' active' : '')}
      data-hud="minimap"
      title={withShortcut(t('mm.toggle'), 'minimap')}
      aria-pressed={modernCtl.minimapOpen}
      onClick={() => modernCtl.toggleMinimap()}
    >
      🧭
    </button>
  );
}

/** Sağ sütunda paneller arasında kalan boşluğa sığan kutu; sığmıyorsa null. */
function fitBox(root: HTMLElement): { size: number; bottom: number } | null {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const left = vw - 12 - MAX_SIZE - GAP;
  let top = 0;
  let floor = vh - 10;
  for (const el of root.querySelectorAll<HTMLElement>(OBSTACLES)) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.right <= left || r.left >= vw) continue;
    // Bildirim yığını üstten uzar: ekranın yarısını geçse de altındaki boşluk kullanılabilir
    const fromTop = r.top + r.height / 2 < vh / 2 || el.closest('.mod-top-banner-stack') !== null;
    if (fromTop) top = Math.max(top, r.bottom);
    else floor = Math.min(floor, r.top - GAP);
  }
  const legend = root.querySelector<HTMLElement>('.mod-legend-chip');
  const reserved = legend ? legend.offsetHeight + GAP : 0;
  const size = Math.min(MAX_SIZE, Math.floor(floor - top - GAP - reserved));
  return size < MIN_SIZE ? null : { size, bottom: vh - floor };
}

export function Minimap() {
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const frameRef = useRef<SVGPolygonElement>(null);
  const open = modernCtl.minimapOpen;

  useEffect(() => {
    const box = boxRef.current;
    const canvas = canvasRef.current;
    const frame = frameRef.current;
    const root = box?.closest<HTMLElement>('.modern-root');
    if (!open || !box || !canvas || !frame || !root) return;

    let raf = 0;
    let lastCheck = -Infinity;
    let lastSig = -1;
    let lastQuad = '';
    let lastLayout = '';
    let image: ImageData | null = null;

    const layout = (): void => {
      const fit = fitBox(root);
      const key = fit ? `${fit.size}|${fit.bottom}` : 'none';
      if (key === lastLayout) return;
      lastLayout = key;
      box.style.visibility = fit ? 'visible' : 'hidden';
      root.classList.toggle('mm-shown', fit !== null);
      if (!fit) return;
      box.style.width = box.style.height = `${fit.size}px`;
      box.style.bottom = `${fit.bottom}px`;
      root.style.setProperty('--mm-top', `${fit.bottom + fit.size + GAP}px`);
    };

    const repaint = (): void => {
      const { game, renderer, overlay } = modernCtl;
      if (!game || !renderer) return;
      const sig = minimapSignature(game.state, overlay);
      if (sig === lastSig) return;
      lastSig = sig;
      const { w, h } = game.state.grid;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      if (!image || image.width !== w || image.height !== h) {
        canvas.width = w;
        canvas.height = h;
        image = ctx.createImageData(w, h);
      }
      paintMinimap(game.state, overlay, (idx, ov) => renderer.overlayColorAt?.(idx, ov) ?? null, image.data);
      ctx.putImageData(image, 0, 0);
    };

    const step = (now: number): void => {
      raf = requestAnimationFrame(step);
      if (now - lastCheck >= REFRESH_MS) {
        lastCheck = now;
        repaint();
        layout(); // bildirim yığınına eklenenler gözlenmez
      }
      const quad = modernCtl.renderer?.getViewCorners?.() ?? [];
      const grid = modernCtl.game?.state.grid;
      if (!grid) return;
      const pts = quad
        .map((p) => `${((p.gx / grid.w) * 100).toFixed(1)},${((p.gy / grid.h) * 100).toFixed(1)}`)
        .join(' ');
      if (pts !== lastQuad) {
        lastQuad = pts;
        frame.setAttribute('points', pts);
      }
    };

    layout();
    raf = requestAnimationFrame(step);
    // Panel açılınca/kapanınca/boyutlanınca yer yeniden hesaplanır
    const observer = new ResizeObserver(layout);
    const watch = (): void => {
      observer.disconnect();
      for (const el of root.querySelectorAll(`${OBSTACLES}, .mod-legend-chip`)) observer.observe(el);
      layout();
    };
    watch();
    const mutations = new MutationObserver(watch);
    mutations.observe(root, { childList: true });
    const dock = root.querySelector('.mod-dock-wrap');
    if (dock) mutations.observe(dock, { childList: true, subtree: true });
    window.addEventListener('resize', layout);

    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      mutations.disconnect();
      window.removeEventListener('resize', layout);
      root.classList.remove('mm-shown');
      root.style.removeProperty('--mm-top');
    };
  }, [open]);

  if (!open) return null;

  const goTo = (e: PointerEvent): void => {
    const box = boxRef.current;
    const grid = modernCtl.game?.state.grid;
    if (!box || !grid) return;
    const r = box.getBoundingClientRect();
    modernCtl.renderer?.centerOnTile(
      ((e.clientX - r.left) / r.width) * grid.w - 0.5,
      ((e.clientY - r.top) / r.height) * grid.h - 0.5,
    );
  };

  return (
    <div
      ref={boxRef}
      class="mod-minimap"
      role="img"
      aria-label={t('mm.label')}
      title={t('mm.hint')}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        goTo(e);
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) goTo(e);
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <canvas ref={canvasRef} />
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <polygon ref={frameRef} vector-effect="non-scaling-stroke" />
      </svg>
    </div>
  );
}
