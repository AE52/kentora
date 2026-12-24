// Kentora — grafik kalitesi: seviye profilleri, kaydedilen ayar ve kare hızına göre otomatik seçim.
// Yalnız çizimi etkiler; simülasyon durumuna, tohumuna ya da adım sayısına hiçbir yerden dokunmaz.

export type GraphicsLevel = 'low' | 'medium' | 'high';
export type GraphicsMode = GraphicsLevel | 'auto';
export const GRAPHICS_MODES: readonly GraphicsMode[] = ['auto', 'low', 'medium', 'high'];
const LEVELS: readonly GraphicsLevel[] = ['low', 'medium', 'high'];

export interface QualityProfile {
  level: GraphicsLevel;
  /** Ekrandaki araç / yaya sayısı çarpanı. */
  vehicles: number;
  pedestrians: number;
  /** full: temas + uzayan gölge · contact: yalnız taban gölgesi · off. */
  shadows: 'full' | 'contact' | 'off';
  /** Yanan pencere oranı çarpanı. */
  windows: number;
  /** Pencere/vitrin çevresindeki ışık taşması ve lamba ampulü ayrıntısı. */
  glow: boolean;
  /** Farı çizilen en fazla araç. */
  headlights: number;
  /** Yağmur, kar ve sis parçacığı çarpanı. */
  weather: number;
  /** Alev, duman, buhar ve su jeti parçacığı çarpanı (olay halkası, rozet ve ekip aracı her seviyede çizilir). */
  effects: number;
}

export const QUALITY_PROFILES: Readonly<Record<GraphicsLevel, QualityProfile>> = {
  low: { level: 'low', vehicles: 0.4, pedestrians: 0.2, shadows: 'off', windows: 0.55, glow: false, headlights: 0, weather: 0.35, effects: 0.35 },
  medium: { level: 'medium', vehicles: 0.7, pedestrians: 0.55, shadows: 'contact', windows: 1, glow: false, headlights: 60, weather: 0.65, effects: 0.6 },
  high: { level: 'high', vehicles: 1, pedestrians: 1, shadows: 'full', windows: 1, glow: true, headlights: 120, weather: 1, effects: 1 },
};

/** Seviyenin çizim çözünürlüğü (CSS pikseli başına). Yüksek, açılıştaki değerle aynıdır. */
export function renderResolution(level: GraphicsLevel, dpr: number): number {
  const d = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  if (level === 'high') return Math.min(2, d);
  if (level === 'medium') return Math.min(1.5, d);
  return d >= 1.35 ? 1 : 0.75 * d;
}

// ---------------------------------------------------------------------------------------------------------
// Otomatik seçim
// ---------------------------------------------------------------------------------------------------------

const WINDOW_SEC = 2;
/** Seviye değişiminden (doku/çözünürlük yenileme) sonra ölçülmeyen süre. */
const SETTLE_SEC = 3;
const DROP_WINDOWS = 2;
const RAISE_WINDOWS = 8;
const DROP_FPS = 38;
const RAISE_FPS = 55;
/** Yükseltme bu süre içinde geri düşerse seviye tutmamış demektir. */
const FAILED_RAISE_SEC = 90;
const FIRST_BLOCK_SEC = 300;
const MAX_BLOCK_SEC = 3600;

/**
 * Kare süresinden kademeli kalite. Salınımı üç şey önler: düşürme (38) ve yükseltme (55) eşikleri ayrıdır,
 * yükseltme çok daha uzun süre kararlılık ister ve tutmayan bir yükseltme giderek uzayan süreyle yasaklanır.
 */
export class AutoQuality {
  level: GraphicsLevel;
  private clock = 0;
  private settleUntil = SETTLE_SEC;
  private sum = 0;
  private frames = 0;
  private slow = 0;
  private fast = 0;
  private raisedAt = -Infinity;
  private blockUntil = 0;
  private blockSec = FIRST_BLOCK_SEC;
  /** Düşürmeden önceki hız: 30 Hz'e sabitlenmiş ekranı yavaş bilgisayardan ayırmak için. */
  private fpsBeforeDrop = 0;
  private droppedFrom: GraphicsLevel | null = null;
  private capped30 = false;

  constructor(start: GraphicsLevel = 'high') {
    this.level = start;
  }

  /** Yeni şehir ekrana geldiğinde: ilk saniyeler (doku pişirme) ölçülmez. */
  restart(): void {
    this.settleUntil = this.clock + SETTLE_SEC;
    this.reset();
  }

  private reset(): void {
    this.sum = 0;
    this.frames = 0;
    this.slow = 0;
    this.fast = 0;
  }

  private change(step: -1 | 1): boolean {
    const next = LEVELS[LEVELS.indexOf(this.level) + step];
    if (!next) return false;
    this.level = next;
    this.settleUntil = this.clock + SETTLE_SEC;
    this.reset();
    return true;
  }

  /** Bir kareyi işler; seviye değiştiyse true. */
  frame(dtSec: number): boolean {
    // Sekme arkadayken ya da tek seferlik takılmada gelen dev kareler ortalamayı bozmasın
    if (!(dtSec > 0) || dtSec > 0.4) return false;
    this.clock += dtSec;
    if (this.clock < this.settleUntil) return false;
    this.sum += dtSec;
    this.frames++;
    if (this.sum < WINDOW_SEC) return false;
    const fps = this.frames / this.sum;
    this.sum = 0;
    this.frames = 0;
    return this.window(fps);
  }

  private window(fps: number): boolean {
    const dropAt = this.capped30 ? 22 : DROP_FPS;
    const raiseAt = this.capped30 ? 28.5 : RAISE_FPS;
    if (fps < dropAt) {
      this.slow++;
      this.fast = 0;
    } else if (fps >= raiseAt) {
      this.fast++;
      this.slow = 0;
    } else {
      this.slow = 0;
      this.fast = 0;
    }

    if (this.droppedFrom && !this.capped30) {
      // Düşürme hiçbir şey kazandırmadı ve hız tam 30: ekran/pil tasarrufu sınırı → eski seviyeye dön
      const from = this.droppedFrom;
      this.droppedFrom = null;
      const at30 = (f: number) => f > 28.5 && f < 31.5;
      if (at30(fps) && at30(this.fpsBeforeDrop)) {
        this.capped30 = true;
        this.level = from;
        this.settleUntil = this.clock + SETTLE_SEC;
        this.reset();
        return true;
      }
    }

    if (this.slow >= DROP_WINDOWS) {
      if (this.clock - this.raisedAt < FAILED_RAISE_SEC) {
        this.blockUntil = this.clock + this.blockSec;
        this.blockSec = Math.min(MAX_BLOCK_SEC, this.blockSec * 2);
      }
      const from = this.level;
      if (!this.change(-1)) return false;
      this.fpsBeforeDrop = fps;
      this.droppedFrom = from;
      return true;
    }
    if (this.fast >= RAISE_WINDOWS && this.clock >= this.blockUntil) {
      if (!this.change(1)) return false;
      this.raisedAt = this.clock;
      return true;
    }
    return false;
  }
}

// ---------------------------------------------------------------------------------------------------------
// Ayar
// ---------------------------------------------------------------------------------------------------------

const KEY = 'kentora_graphics';

interface Stored {
  mode: GraphicsMode;
  showFps: boolean;
  /** Otomatik modun son bulduğu seviye: zayıf bilgisayar her açılışta baştan yavaş başlamasın. */
  auto: GraphicsLevel;
}

function read(): Stored {
  const def: Stored = { mode: 'auto', showFps: false, auto: 'high' };
  try {
    if (typeof localStorage === 'undefined') return def;
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Stored> | null;
    if (!v) return def;
    return {
      mode: GRAPHICS_MODES.includes(v.mode as GraphicsMode) ? (v.mode as GraphicsMode) : 'auto',
      showFps: v.showFps === true,
      auto: LEVELS.includes(v.auto as GraphicsLevel) ? (v.auto as GraphicsLevel) : 'high',
    };
  } catch {
    return def;
  }
}

/** Kontrolcünün kullandığı canlı ayar: seçilen mod + geçerli profil. */
export class GraphicsSettings {
  mode: GraphicsMode;
  showFps: boolean;
  private auto: AutoQuality;

  constructor(private readonly onChange: () => void) {
    const s = read();
    this.mode = s.mode;
    this.showFps = s.showFps;
    this.auto = new AutoQuality(s.auto);
  }

  get level(): GraphicsLevel {
    return this.mode === 'auto' ? this.auto.level : this.mode;
  }
  get profile(): QualityProfile {
    return QUALITY_PROFILES[this.level];
  }

  setMode(mode: GraphicsMode): void {
    if (mode === this.mode) return;
    // Otomatiğe dönüşte elle seçilmiş son seviyeden başla: ani sıçrama olmasın
    if (mode === 'auto') this.auto = new AutoQuality(this.level);
    this.mode = mode;
    this.save();
    this.onChange();
  }
  setShowFps(on: boolean): void {
    this.showFps = on;
    this.save();
    this.onChange();
  }

  restart(): void {
    this.auto.restart();
  }
  /** Her karede gerçek kare süresiyle çağrılır. */
  frame(dtSec: number): void {
    if (this.mode === 'auto' && this.auto.frame(dtSec)) {
      this.save();
      this.onChange();
    }
  }

  private save(): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(KEY, JSON.stringify({ mode: this.mode, showFps: this.showFps, auto: this.auto.level } satisfies Stored));
      }
    } catch {
      /* ayar yalnız bu oturumda geçerli olur */
    }
  }
}
