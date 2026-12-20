// Kentora — giriş noktası: Pixi uygulamasını kurar, Preact arayüzünü bağlar.
import { Application } from 'pixi.js';
import { render } from 'preact';
import { ctl } from './controller';
import { onLangChange } from './modern/i18n/i18n';
import { App, applyDocumentTexts } from './shell/App';
import './shell/shell.css';

/** Belge kaymasını ve arayüz üstünde tarayıcı pinch-to-zoom kaymasını kilitler. */
function installViewportGuards(): void {
  const resetScroll = () => {
    if (window.scrollX || window.scrollY) window.scrollTo(0, 0);
    if (document.documentElement.scrollTop) document.documentElement.scrollTop = 0;
    if (document.documentElement.scrollLeft) document.documentElement.scrollLeft = 0;
    if (document.body.scrollTop) document.body.scrollTop = 0;
    if (document.body.scrollLeft) document.body.scrollLeft = 0;
  };
  resetScroll();
  window.addEventListener('scroll', resetScroll, { passive: true });
  document.addEventListener('scroll', resetScroll, { passive: true });
  window.addEventListener('resize', resetScroll, { passive: true });
  window.visualViewport?.addEventListener('scroll', resetScroll, { passive: true });
  window.visualViewport?.addEventListener('resize', resetScroll, { passive: true });
  // Ctrl+tekerlek / trackpad pinch tarayıcıyı değil haritayı yakınlaştırsın.
  window.addEventListener('wheel', (e) => {
    if (e.ctrlKey) e.preventDefault();
  }, { passive: false });
  for (const ev of ['gesturestart', 'gesturechange', 'gestureend'] as const) {
    window.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
  }
}

async function boot(): Promise<void> {
  installViewportGuards();
  applyDocumentTexts();
  onLangChange(applyDocumentTexts);
  render(<App />, document.getElementById('ui')!);
  try {
    const app = new Application();
    await app.init({
      resizeTo: window,
      background: 0x131824,
      antialias: true,
      autoDensity: true,
      resolution: Math.min(2, window.devicePixelRatio || 1),
    });
    document.getElementById('stage')!.appendChild(app.canvas);
    ctl.app = app;
  } catch (err) {
    console.error(err);
    ctl.bootError = 'shell.webglError';
  }
  ctl.setScreen('menu');
  (window as unknown as { ctl: typeof ctl }).ctl = ctl;
}

void boot();
