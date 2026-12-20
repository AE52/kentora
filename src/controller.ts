// Kentora — kabuk kontrolcüsü.
// Şehir modu (src/modern/**) `ctl` nesnesini bu yoldan içe aktarır; bu dosya o arayüzün küçük bir
// karşılığıdır: Pixi uygulaması, ekran durumu ve şehir modunun çağırdığı geçiş yöntemleri.
// Not: Bu dosya dışa aktarma betiğinin şablonundan üretilir; şehir modu kaynakları değiştirilmez.
import type { Application } from 'pixi.js';

export type Screen = 'loading' | 'menu' | 'modern_setup' | 'modern';

export class ShellController {
  /** Tek Pixi uygulaması (src/main.tsx içinde oluşturulur, pencereye göre boyutlanır). */
  app!: Application;
  screen: Screen = 'loading';
  /** Açılışta oluşan hata (ör. WebGL yok) — sözlük anahtarı; başlangıç ekranında etkin dilde gösterilir. */
  bootError: string | null = null;
  version = 0;
  private listeners = new Set<() => void>();
  private modernUnmountHook: (() => void) | null = null;

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  emit(): void {
    this.version++;
    for (const l of this.listeners) l();
  }

  setScreen(s: Screen): void {
    this.screen = s;
    this.emit();
  }

  /** Şehir kontrolcüsünün çıkış/temizlik kancasını kaydeder (döngüsel bağımlılık olmadan). */
  registerModernUnmount(fn: () => void): void {
    this.modernUnmountHook = fn;
  }

  /** Harita ve sandbox kurulum ekranını açar. */
  openModernSetup(): void {
    this.setScreen('modern_setup');
  }

  /** Oyun içi şehir ekranına geçer. */
  enterModernMode(): void {
    this.setScreen('modern');
  }

  /** Şehirden temizce çıkıp başlangıç ekranına döner. */
  exitModernToMenu(): void {
    this.modernUnmountHook?.();
    this.setScreen('menu');
  }
}

export const ctl = new ShellController();
