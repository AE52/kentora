// Kentora — Sıfır harici ses dosyasına bağımlı, tamamen prosedürel WebAudio API
// tabanlı çağdaş kent ses peyzajı ve modern arayüz/inşaat efekt motoru.
// Headless / Node / test ortamlarında veya AudioContext yokluğunda %100 sessiz ve hatasız çalışır.

export type ModernWeather = 'sunny' | 'cloudy' | 'rain' | 'fog' | 'snow';

export interface ModernAmbienceParams {
  population: number;
  trafficIntensity: number;
  weather: ModernWeather;
  isNight: boolean;
  zoom: number;
}

export type ModernSfxId =
  | 'click'
  | 'tab'
  | 'road'
  | 'zone'
  | 'build'
  | 'bulldoze'
  | 'pipe'
  | 'power'
  | 'transit'
  | 'milestone'
  | 'photo'
  | 'disaster'
  | 'siren'
  | 'error'
  | 'undo';

export interface ModernAudioSettings {
  masterVolume: number;
  ambientVolume: number;
  sfxVolume: number;
  muted: boolean;
}

export const MODERN_AUDIO_STORAGE_KEY = 'kentora_audio_v1';

const DEFAULT_SETTINGS: ModernAudioSettings = {
  masterVolume: 0.65,
  ambientVolume: 0.55,
  sfxVolume: 0.75,
  muted: false,
};

const DEFAULT_AMBIENCE_PARAMS: ModernAmbienceParams = {
  population: 0,
  trafficIntensity: 0,
  weather: 'sunny',
  isNight: false,
  zoom: 0.85,
};

/** Aynı efektin art arda patlamasını engelleyen en küçük bekleme süreleri (ms). */
const SFX_COOLDOWN_MS: Record<ModernSfxId, number> = {
  click: 28,
  tab: 45,
  road: 48,
  zone: 45,
  build: 65,
  bulldoze: 80,
  pipe: 60,
  power: 65,
  transit: 160,
  milestone: 700,
  photo: 180,
  disaster: 850,
  siren: 1500,
  error: 110,
  undo: 55,
};

/** Bölge boyama tınısında kulağı okşayan pentatonik notalar (C5, D5, E5, G5, A5). */
const ZONE_PENTATONIC_HZ = [523.25, 587.33, 659.25, 783.99, 880.0];

/** Gündüz park/doğa kuş tınıları için yumuşak doğal ezgi kalıpları (Hz). */
const BIRD_MOTIFS: ReadonlyArray<ReadonlyArray<{ f0: number; f1: number; dur: number; gap: number }>> = [
  [
    { f0: 2450, f1: 2980, dur: 0.085, gap: 0.05 },
    { f0: 2760, f1: 2320, dur: 0.11, gap: 0 },
  ],
  [
    { f0: 2150, f1: 2620, dur: 0.07, gap: 0.045 },
    { f0: 2620, f1: 3120, dur: 0.08, gap: 0.055 },
    { f0: 2880, f1: 2440, dur: 0.12, gap: 0 },
  ],
  [
    { f0: 2860, f1: 2520, dur: 0.09, gap: 0.06 },
    { f0: 2680, f1: 3040, dur: 0.095, gap: 0 },
  ],
];

interface AmbienceGraph {
  root: GainNode;
  // Katman 1 — Yumuşak Kent/Trafik Uğultusu (120-420 Hz bant geçiren pembe gürültü)
  citySource: AudioBufferSourceNode;
  cityBand: BiquadFilterNode;
  cityLow: BiquadFilterNode;
  cityGain: GainNode;
  // Katman 2 — Rüzgâr & Kıyı Esintisi (280-650 Hz LFO nefesli alçak geçiren)
  windSource: AudioBufferSourceNode;
  windFilter: BiquadFilterNode;
  windLfo: OscillatorNode;
  windLfoGain: GainNode;
  windBreathLfo: OscillatorNode;
  windBreathGain: GainNode;
  windGain: GainNode;
  // Katman 3 — Gerçek Zamanlı Yağmur (yüksek geçiren yumuşak yağmur hışırtısı)
  rainSource: AudioBufferSourceNode;
  rainHigh: BiquadFilterNode;
  rainLow: BiquadFilterNode;
  rainLfo: OscillatorNode;
  rainLfoGain: GainNode;
  rainGain: GainNode;
  // Katman 4 — Gece Sakinliği dingin hava yatağı
  nightSource: AudioBufferSourceNode;
  nightFilter: BiquadFilterNode;
  nightGain: GainNode;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function nowMs(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

function musicalGain(v: number): number {
  const c = clamp(v, 0, 1);
  if (c <= 0.0005) return 0;
  return Math.pow(c, 1.35);
}

function getAudioContextCtor(): (typeof AudioContext) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

function normalizeWeather(weather: unknown): ModernWeather {
  if (
    weather === 'sunny' ||
    weather === 'cloudy' ||
    weather === 'rain' ||
    weather === 'fog' ||
    weather === 'snow'
  ) {
    return weather;
  }
  return 'sunny';
}

function normalizeAmbienceParams(params: Partial<ModernAmbienceParams>): ModernAmbienceParams {
  const pop =
    typeof params.population === 'number' && Number.isFinite(params.population)
      ? Math.max(0, params.population)
      : DEFAULT_AMBIENCE_PARAMS.population;
  let traffic =
    typeof params.trafficIntensity === 'number' && Number.isFinite(params.trafficIntensity)
      ? params.trafficIntensity
      : DEFAULT_AMBIENCE_PARAMS.trafficIntensity;
  // 0..100 yüzdelik veya 0..1 normalize değerlerin her ikisini de güvenle destekle.
  if (traffic > 1) traffic = traffic / 100;
  traffic = clamp(traffic, 0, 1);

  const zoom =
    typeof params.zoom === 'number' && Number.isFinite(params.zoom)
      ? clamp(params.zoom, 0.15, 4.0)
      : DEFAULT_AMBIENCE_PARAMS.zoom;

  return {
    population: pop,
    trafficIntensity: traffic,
    weather: normalizeWeather(params.weather),
    isNight: Boolean(params.isNight),
    zoom,
  };
}

function getStorage(): Storage | null {
  try {
    if (typeof window === 'undefined') return null;
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

function loadSettings(): ModernAudioSettings {
  try {
    const storage = getStorage();
    if (!storage) return { ...DEFAULT_SETTINGS };
    const raw = storage.getItem(MODERN_AUDIO_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<ModernAudioSettings>;
    return {
      masterVolume:
        typeof parsed.masterVolume === 'number' && Number.isFinite(parsed.masterVolume)
          ? clamp(parsed.masterVolume, 0, 1)
          : DEFAULT_SETTINGS.masterVolume,
      ambientVolume:
        typeof parsed.ambientVolume === 'number' && Number.isFinite(parsed.ambientVolume)
          ? clamp(parsed.ambientVolume, 0, 1)
          : DEFAULT_SETTINGS.ambientVolume,
      sfxVolume:
        typeof parsed.sfxVolume === 'number' && Number.isFinite(parsed.sfxVolume)
          ? clamp(parsed.sfxVolume, 0, 1)
          : DEFAULT_SETTINGS.sfxVolume,
      muted: typeof parsed.muted === 'boolean' ? parsed.muted : DEFAULT_SETTINGS.muted,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettings(settings: ModernAudioSettings): void {
  try {
    const storage = getStorage();
    if (!storage) return;
    storage.setItem(MODERN_AUDIO_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Gizli sekme veya depolama kotası kısıtını sessizce yoksay.
  }
}

function rampLinear(param: AudioParam, target: number, now: number, durationSec: number): void {
  const safeTarget = Number.isFinite(target) ? target : 0;
  param.cancelScheduledValues(now);
  param.setValueAtTime(param.value, now);
  param.linearRampToValueAtTime(safeTarget, now + Math.max(0.015, durationSec));
}

/**
 * Döngü sınırında tık/çıt yapmayan (equal-power crossfade) pürüzsüz pembe gürültü tamponu.
 */
function createPinkNoiseBuffer(ctx: AudioContext, seconds = 4.2): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const length = Math.max(1024, Math.floor(sampleRate * seconds));
  const xfade = Math.min(Math.floor(sampleRate * 0.16), Math.floor(length / 6));
  const rawLen = length + xfade;
  const raw = new Float32Array(rawLen);

  // Paul Kellet 7-kademeli pembe gürültü filtresi
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  let b4 = 0;
  let b5 = 0;
  let b6 = 0;

  let peak = 0.001;
  for (let i = 0; i < rawLen; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.96900 * b2 + white * 0.1538520;
    b3 = 0.86650 * b3 + white * 0.3104856;
    b4 = 0.55000 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.0168980;
    const sample = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
    b6 = white * 0.115926;
    raw[i] = sample;
    const abs = Math.abs(sample);
    if (abs > peak) peak = abs;
  }

  const buffer = ctx.createBuffer(1, length, sampleRate);
  const out = buffer.getChannelData(0);
  const norm = 0.82 / peak;

  for (let i = 0; i < length; i++) {
    out[i] = raw[i] * norm;
  }
  // Kuyruğu başa yumuşak biçimde çapraz geçirerek kusursuz döngü elde et.
  for (let i = 0; i < xfade; i++) {
    const t = i / xfade;
    const fadeIn = Math.sin(t * Math.PI * 0.5);
    const fadeOut = Math.cos(t * Math.PI * 0.5);
    out[i] = out[i] * fadeIn + raw[length + i] * norm * fadeOut;
  }
  return buffer;
}

/**
 * Yumuşak yağmur ve zarif efekt geçişleri için çapraz geçişli hafif filtrelenmiş beyaz gürültü tamponu.
 */
function createSoftNoiseBuffer(ctx: AudioContext, seconds = 3.5): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const length = Math.max(1024, Math.floor(sampleRate * seconds));
  const xfade = Math.min(Math.floor(sampleRate * 0.12), Math.floor(length / 6));
  const rawLen = length + xfade;
  const raw = new Float32Array(rawLen);

  let prev = 0;
  for (let i = 0; i < rawLen; i++) {
    const white = Math.random() * 2 - 1;
    // Çok hafif yumuşatma ile sert dijital cızırtıyı gider.
    const smooth = white * 0.72 + prev * 0.28;
    prev = smooth;
    raw[i] = smooth * 0.75;
  }

  const buffer = ctx.createBuffer(1, length, sampleRate);
  const out = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    out[i] = raw[i];
  }
  for (let i = 0; i < xfade; i++) {
    const t = i / xfade;
    const fadeIn = Math.sin(t * Math.PI * 0.5);
    const fadeOut = Math.cos(t * Math.PI * 0.5);
    out[i] = out[i] * fadeIn + raw[length + i] * fadeOut;
  }
  return buffer;
}

export class ModernSoundEngine {
  private settings: ModernAudioSettings = loadSettings();
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private ambientGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private pinkNoiseBuffer: AudioBuffer | null = null;
  private softNoiseBuffer: AudioBuffer | null = null;

  private ambience: AmbienceGraph | null = null;
  private ambienceActive = false;
  private lastParams: ModernAmbienceParams = { ...DEFAULT_AMBIENCE_PARAMS };

  private accentTimerId: number | null = null;
  private lastPlayedAt = new Map<ModernSfxId, number>();
  private zoneNoteIndex = 0;
  private listeners = new Set<() => void>();

  private unlockInstalled = false;
  private unlockCleanup: (() => void) | null = null;

  constructor() {
    this.installAutoUnlock();
  }

  /** Bu ortamda WebAudio API destekleniyor mu? */
  isSupported(): boolean {
    return getAudioContextCtor() !== null;
  }

  /** AudioContext ilk kullanıcı etkileşimiyle açılıp çalışır duruma geldi mi? */
  isUnlocked(): boolean {
    return this.ctx !== null && this.ctx.state === 'running';
  }

  getSettings(): ModernAudioSettings {
    return { ...this.settings };
  }

  /** Arayüz kontrolleri için ayar değişikliği aboneliği. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    for (const fn of this.listeners) {
      try {
        fn();
      } catch {
        // Dinleyici hatası ses motorunu etkilemesin.
      }
    }
  }

  setMasterVolume(v: number): void {
    const next = clamp(Number.isFinite(v) ? v : DEFAULT_SETTINGS.masterVolume, 0, 1);
    if (Math.abs(next - this.settings.masterVolume) < 0.0005) return;
    this.settings = { ...this.settings, masterVolume: next };
    saveSettings(this.settings);
    this.applyBusGains();
    this.emit();
  }

  setAmbientVolume(v: number): void {
    const next = clamp(Number.isFinite(v) ? v : DEFAULT_SETTINGS.ambientVolume, 0, 1);
    if (Math.abs(next - this.settings.ambientVolume) < 0.0005) return;
    this.settings = { ...this.settings, ambientVolume: next };
    saveSettings(this.settings);
    this.applyBusGains();
    this.emit();
  }

  setSfxVolume(v: number): void {
    const next = clamp(Number.isFinite(v) ? v : DEFAULT_SETTINGS.sfxVolume, 0, 1);
    if (Math.abs(next - this.settings.sfxVolume) < 0.0005) return;
    this.settings = { ...this.settings, sfxVolume: next };
    saveSettings(this.settings);
    this.applyBusGains();
    this.emit();
  }

  setMuted(m: boolean): void {
    const next = Boolean(m);
    if (next === this.settings.muted) return;
    this.settings = { ...this.settings, muted: next };
    saveSettings(this.settings);
    this.applyBusGains();
    this.emit();
  }

  toggleMute(): boolean {
    this.setMuted(!this.settings.muted);
    return this.settings.muted;
  }

  /**
   * İlk kullanıcı tıklamasında veya tuş vuruşunda AudioContext'i güvenle açar.
   * Headless / Node ortamında hatasız false döner.
   */
  unlock(): boolean {
    const Ctor = getAudioContextCtor();
    if (!Ctor) return false;
    try {
      if (!this.ctx) {
        const ctx = new Ctor();
        const compressor = ctx.createDynamicsCompressor();
        compressor.threshold.value = -16;
        compressor.knee.value = 20;
        compressor.ratio.value = 3.5;
        compressor.attack.value = 0.008;
        compressor.release.value = 0.18;

        const master = ctx.createGain();
        master.gain.value = this.settings.muted ? 0 : musicalGain(this.settings.masterVolume);

        const ambient = ctx.createGain();
        ambient.gain.value = musicalGain(this.settings.ambientVolume);

        const sfx = ctx.createGain();
        sfx.gain.value = musicalGain(this.settings.sfxVolume);

        ambient.connect(master);
        sfx.connect(master);
        master.connect(compressor);
        compressor.connect(ctx.destination);

        this.ctx = ctx;
        this.masterGain = master;
        this.ambientGain = ambient;
        this.sfxGain = sfx;
      }

      if (this.ctx.state === 'suspended') {
        const res = this.ctx.resume();
        if (res && typeof res.then === 'function') {
          res
            .then(() => {
              this.removeAutoUnlock();
              if (this.ambienceActive) {
                this.ensureAmbienceGraph();
                this.applyAmbienceTargets(this.lastParams, 0.85);
                this.scheduleNextAccent();
              }
              this.emit();
            })
            .catch(() => {
              // Kısıtlı ortamda sessizce yoksay.
            });
        }
      } else if (this.ctx.state === 'running') {
        this.removeAutoUnlock();
        if (this.ambienceActive) {
          this.ensureAmbienceGraph();
          this.applyAmbienceTargets(this.lastParams, 0.65);
          this.scheduleNextAccent();
        }
      }
      return true;
    } catch {
      return false;
    }
  }

  /** İlk pointerdown veya keydown etkileşiminde motoru otomatik uyandırır (idempotent). */
  installAutoUnlock(): void {
    if (
      this.unlockInstalled ||
      typeof window === 'undefined' ||
      typeof window.addEventListener !== 'function' ||
      !this.isSupported()
    ) {
      return;
    }
    this.unlockInstalled = true;
    const onGesture = () => {
      this.unlock();
      if (this.ctx && this.ctx.state === 'running') {
        this.removeAutoUnlock();
      }
    };
    window.addEventListener('pointerdown', onGesture, { capture: true, passive: true });
    window.addEventListener('keydown', onGesture, { capture: true, passive: true });
    this.unlockCleanup = () => {
      window.removeEventListener('pointerdown', onGesture, true);
      window.removeEventListener('keydown', onGesture, true);
    };
  }

  private removeAutoUnlock(): void {
    if (this.unlockCleanup) {
      try {
        this.unlockCleanup();
      } catch {
        // yoksay
      }
      this.unlockCleanup = null;
    }
    this.unlockInstalled = false;
  }

  private applyBusGains(): void {
    if (!this.ctx || !this.masterGain || !this.ambientGain || !this.sfxGain) return;
    try {
      const now = this.ctx.currentTime;
      const masterTarget = this.settings.muted ? 0 : musicalGain(this.settings.masterVolume);
      const ambientTarget = musicalGain(this.settings.ambientVolume);
      const sfxTarget = musicalGain(this.settings.sfxVolume);

      rampLinear(this.masterGain.gain, masterTarget, now, 0.045);
      rampLinear(this.ambientGain.gain, ambientTarget, now, 0.045);
      rampLinear(this.sfxGain.gain, sfxTarget, now, 0.045);
    } catch {
      // yoksay
    }
  }

  private getPinkBuffer(ctx: AudioContext): AudioBuffer {
    if (!this.pinkNoiseBuffer) {
      this.pinkNoiseBuffer = createPinkNoiseBuffer(ctx, 4.2);
    }
    return this.pinkNoiseBuffer;
  }

  private getSoftBuffer(ctx: AudioContext): AudioBuffer {
    if (!this.softNoiseBuffer) {
      this.softNoiseBuffer = createSoftNoiseBuffer(ctx, 3.5);
    }
    return this.softNoiseBuffer;
  }

  /**
   * Çağdaş kent ortam sesini başlatır. Henüz kullanıcı etkileşimi olmadıysa
   * ilk tıklama/tuş vuruşunda otomatik yumuşak giriş yapar.
   */
  startAmbience(initialParams?: Partial<ModernAmbienceParams>): void {
    if (initialParams) {
      this.lastParams = normalizeAmbienceParams({ ...this.lastParams, ...initialParams });
    }
    this.ambienceActive = true;
    if (!this.isSupported()) return;

    this.installAutoUnlock();
    if (this.ctx && this.ctx.state === 'running') {
      this.ensureAmbienceGraph();
      this.applyAmbienceTargets(this.lastParams, 0.9);
      this.scheduleNextAccent();
    }
  }

  /** Ortam sesini tık/patlama yapmadan yumuşakça sönümleyip durdurur. */
  stopAmbience(): void {
    this.ambienceActive = false;
    this.clearAccentTimer();

    const graph = this.ambience;
    this.ambience = null;
    if (!graph || !this.ctx) return;

    try {
      const now = this.ctx.currentTime;
      rampLinear(graph.root.gain, 0, now, 0.42);
      const stopAt = now + 0.48;
      graph.citySource.stop(stopAt);
      graph.windSource.stop(stopAt);
      graph.windLfo.stop(stopAt);
      graph.windBreathLfo.stop(stopAt);
      graph.rainSource.stop(stopAt);
      graph.rainLfo.stop(stopAt);
      graph.nightSource.stop(stopAt);

      if (typeof window !== 'undefined' && typeof window.setTimeout === 'function') {
        window.setTimeout(() => {
          this.disconnectGraph(graph);
        }, 560);
      } else {
        this.disconnectGraph(graph);
      }
    } catch {
      this.disconnectGraph(graph);
    }
  }

  /**
   * Nüfus, trafik yoğunluğu, hava durumu, gece/gündüz ve kamera yakınlaştırmasına göre
   * tüm ortam ses katmanlarını yumuşak geçişlerle günceller.
   */
  updateAmbience(params: ModernAmbienceParams): void {
    const normalized = normalizeAmbienceParams(params);
    const prevWeather = this.lastParams.weather;
    const prevNight = this.lastParams.isNight;
    this.lastParams = normalized;

    if (!this.ambienceActive || !this.ctx || this.ctx.state !== 'running') {
      return;
    }

    this.ensureAmbienceGraph();
    this.applyAmbienceTargets(normalized, 0.7, prevWeather);

    if (prevNight !== normalized.isNight || prevWeather !== normalized.weather) {
      this.scheduleNextAccent();
    }
  }

  private ensureAmbienceGraph(): void {
    if (this.ambience || !this.ctx || !this.ambientGain) return;
    try {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const pink = this.getPinkBuffer(ctx);
      const soft = this.getSoftBuffer(ctx);

      const root = ctx.createGain();
      root.gain.setValueAtTime(0, now);
      root.gain.linearRampToValueAtTime(1, now + 0.8);
      root.connect(this.ambientGain);

      // --- Katman 1: Yumuşak Kent / Trafik Uğultusu (120-420 Hz bant-geçiren pembe gürültü) ---
      const citySource = ctx.createBufferSource();
      citySource.buffer = pink;
      citySource.loop = true;

      const cityBand = ctx.createBiquadFilter();
      cityBand.type = 'bandpass';
      cityBand.frequency.setValueAtTime(220, now);
      cityBand.Q.setValueAtTime(0.85, now);

      const cityLow = ctx.createBiquadFilter();
      cityLow.type = 'lowpass';
      cityLow.frequency.setValueAtTime(620, now);
      cityLow.Q.setValueAtTime(0.55, now);

      const cityGain = ctx.createGain();
      cityGain.gain.setValueAtTime(0, now);

      citySource.connect(cityBand);
      cityBand.connect(cityLow);
      cityLow.connect(cityGain);
      cityGain.connect(root);

      // --- Katman 2: Rüzgâr & Kıyı Esintisi (280-650 Hz nefes alan LFO modülasyonlu esinti) ---
      const windSource = ctx.createBufferSource();
      windSource.buffer = pink;
      windSource.loop = true;

      const windFilter = ctx.createBiquadFilter();
      windFilter.type = 'lowpass';
      windFilter.frequency.setValueAtTime(420, now);
      windFilter.Q.setValueAtTime(0.65, now);

      const windLfo = ctx.createOscillator();
      windLfo.type = 'sine';
      windLfo.frequency.setValueAtTime(0.09, now); // ~11 sn doğal kıyı nefesi
      const windLfoGain = ctx.createGain();
      windLfoGain.gain.setValueAtTime(65, now);
      windLfo.connect(windLfoGain);
      windLfoGain.connect(windFilter.frequency);

      const windGain = ctx.createGain();
      windGain.gain.setValueAtTime(0, now);

      const windBreathLfo = ctx.createOscillator();
      windBreathLfo.type = 'sine';
      windBreathLfo.frequency.setValueAtTime(0.062, now);
      const windBreathGain = ctx.createGain();
      windBreathGain.gain.setValueAtTime(0, now);
      windBreathLfo.connect(windBreathGain);
      windBreathGain.connect(windGain.gain);

      windSource.connect(windFilter);
      windFilter.connect(windGain);
      windGain.connect(root);

      // --- Katman 3: Gerçek Zamanlı Yağmur (yüksek-geçiren yumuşak yağmur hışırtısı) ---
      const rainSource = ctx.createBufferSource();
      rainSource.buffer = soft;
      rainSource.loop = true;

      const rainHigh = ctx.createBiquadFilter();
      rainHigh.type = 'highpass';
      rainHigh.frequency.setValueAtTime(1250, now);
      rainHigh.Q.setValueAtTime(0.55, now);

      const rainLow = ctx.createBiquadFilter();
      rainLow.type = 'lowpass';
      rainLow.frequency.setValueAtTime(5600, now);
      rainLow.Q.setValueAtTime(0.5, now);

      const rainLfo = ctx.createOscillator();
      rainLfo.type = 'sine';
      rainLfo.frequency.setValueAtTime(0.14, now);
      const rainLfoGain = ctx.createGain();
      rainLfoGain.gain.setValueAtTime(220, now);
      rainLfo.connect(rainLfoGain);
      rainLfoGain.connect(rainHigh.frequency);

      const rainGain = ctx.createGain();
      rainGain.gain.setValueAtTime(0, now);

      rainSource.connect(rainHigh);
      rainHigh.connect(rainLow);
      rainLow.connect(rainGain);
      rainGain.connect(root);

      // --- Katman 4: Gece Sakinliği (çok hafif dingin akşam atmosferi) ---
      const nightSource = ctx.createBufferSource();
      nightSource.buffer = pink;
      nightSource.loop = true;

      const nightFilter = ctx.createBiquadFilter();
      nightFilter.type = 'bandpass';
      nightFilter.frequency.setValueAtTime(260, now);
      nightFilter.Q.setValueAtTime(1.1, now);

      const nightGain = ctx.createGain();
      nightGain.gain.setValueAtTime(0, now);

      nightSource.connect(nightFilter);
      nightFilter.connect(nightGain);
      nightGain.connect(root);

      // Faz çakışmasını önlemek için döngü kaynaklarını farklı başlangıç noktalarından başlat.
      citySource.start(now, 0);
      windSource.start(now, 1.45);
      rainSource.start(now, 0.35);
      nightSource.start(now, 2.7);
      windLfo.start(now);
      windBreathLfo.start(now);
      rainLfo.start(now);

      this.ambience = {
        root,
        citySource,
        cityBand,
        cityLow,
        cityGain,
        windSource,
        windFilter,
        windLfo,
        windLfoGain,
        windBreathLfo,
        windBreathGain,
        windGain,
        rainSource,
        rainHigh,
        rainLow,
        rainLfo,
        rainLfoGain,
        rainGain,
        nightSource,
        nightFilter,
        nightGain,
      };
    } catch {
      this.ambience = null;
    }
  }

  private disconnectGraph(graph: AmbienceGraph): void {
    const nodes: AudioNode[] = [
      graph.citySource,
      graph.cityBand,
      graph.cityLow,
      graph.cityGain,
      graph.windSource,
      graph.windFilter,
      graph.windLfo,
      graph.windLfoGain,
      graph.windBreathLfo,
      graph.windBreathGain,
      graph.windGain,
      graph.rainSource,
      graph.rainHigh,
      graph.rainLow,
      graph.rainLfo,
      graph.rainLfoGain,
      graph.rainGain,
      graph.nightSource,
      graph.nightFilter,
      graph.nightGain,
      graph.root,
    ];
    for (const node of nodes) {
      try {
        node.disconnect();
      } catch {
        // yoksay
      }
    }
  }

  private applyAmbienceTargets(
    params: ModernAmbienceParams,
    rampSec = 0.7,
    prevWeather?: ModernWeather,
  ): void {
    const graph = this.ambience;
    if (!graph || !this.ctx) return;

    try {
      const now = this.ctx.currentTime;
      // ModernCamera tipik zoom aralığı 0.28..2.6 -> 0 (uzak kuşbakışı) .. 1 (yakın sokak)
      const zoomClose = clamp((params.zoom - 0.3) / (2.2 - 0.3), 0, 1);
      const zoomFar = 1 - zoomClose;

      // Nüfus logaritmik ölçek (0 -> 0, 1.000 -> ~0.29, 15.000 -> ~0.75, 60.000+ -> 1.0)
      const popFactor = clamp(Math.log1p(params.population / 220) / Math.log1p(60000 / 220), 0, 1);
      const traffic = clamp(params.trafficIntensity, 0, 1);

      // Katman 1 — Yumuşak Kent/Trafik Uğultusu (120-420 Hz)
      const cityActivity = clamp(popFactor * 0.55 + traffic * 0.65, 0, 1);
      const cityNightMult = params.isNight ? 0.66 : 1.0;
      const cityWeatherMult =
        params.weather === 'snow' ? 0.76 : params.weather === 'fog' ? 0.88 : 1.0;
      const cityFreq = clamp(140 + traffic * 150 + zoomClose * 115, 120, 420);
      const cityTarget =
        cityActivity * (0.42 + zoomClose * 0.58) * cityNightMult * cityWeatherMult * 0.125;

      rampLinear(graph.cityBand.frequency, cityFreq, now, rampSec);
      rampLinear(graph.cityGain.gain, cityTarget, now, rampSec);

      // Katman 2 — Rüzgâr & Kıyı Esintisi (280-650 Hz, uzak zoom'da hafif artar)
      const windWeatherMult =
        params.weather === 'rain'
          ? 1.18
          : params.weather === 'cloudy'
            ? 1.08
            : params.weather === 'fog'
              ? 0.85
              : params.weather === 'snow'
                ? 0.92
                : 1.0;
      const windFreq = clamp(
        365 +
          zoomFar * 145 +
          (params.weather === 'rain' ? 65 : params.weather === 'cloudy' ? 30 : 0) -
          (params.weather === 'snow' ? 35 : 0),
        345,
        585,
      );
      const windTarget = (0.03 + zoomFar * 0.056) * windWeatherMult * (params.isNight ? 0.88 : 1.0);
      const windBreathDepth = Math.min(0.011, windTarget * 0.16);

      rampLinear(graph.windFilter.frequency, windFreq, now, rampSec + 0.15);
      rampLinear(graph.windGain.gain, windTarget, now, rampSec + 0.15);
      rampLinear(graph.windBreathGain.gain, windBreathDepth, now, rampSec + 0.15);

      // Katman 3 — Gerçek Zamanlı Yağmur (yağmurda otomatik açılır, hava açılınca 1.5 sn'de söner)
      const isRaining = params.weather === 'rain';
      const rainTarget = isRaining ? 0.052 + zoomClose * 0.034 : 0;
      const rainRamp = isRaining
        ? prevWeather && prevWeather !== 'rain'
          ? 1.2
          : rampSec
        : 1.5;
      const rainCutoff = 1180 + zoomFar * 420;

      rampLinear(graph.rainHigh.frequency, rainCutoff, now, 0.8);
      rampLinear(graph.rainGain.gain, rainTarget, now, rainRamp);

      // Katman 4 — Gece Sakinliği dingin hava yatağı
      const nightTarget = params.isNight ? 0.024 + zoomFar * 0.012 : 0;
      rampLinear(graph.nightGain.gain, nightTarget, now, 1.35);
    } catch {
      // yoksay
    }
  }

  private clearAccentTimer(): void {
    if (this.accentTimerId !== null && typeof window !== 'undefined') {
      try {
        window.clearTimeout(this.accentTimerId);
      } catch {
        // yoksay
      }
      this.accentTimerId = null;
    }
  }

  private scheduleNextAccent(): void {
    this.clearAccentTimer();
    if (
      !this.ambienceActive ||
      !this.ctx ||
      this.ctx.state !== 'running' ||
      typeof window === 'undefined' ||
      typeof window.setTimeout !== 'function'
    ) {
      return;
    }

    const p = this.lastParams;
    const baseDelayMs = p.isNight
      ? 9000 + Math.random() * 8000
      : 5500 + Math.random() * 7500 + p.trafficIntensity * 3500;

    this.accentTimerId = window.setTimeout(() => {
      this.accentTimerId = null;
      if (!this.ambienceActive || !this.ctx || this.ctx.state !== 'running') return;
      this.playAmbienceAccent();
      this.scheduleNextAccent();
    }, baseDelayMs);
  }

  /** Katman 4 canlı detayları: gündüz park kuşları veya gece sakin cırcır/dinginlik. */
  private playAmbienceAccent(): void {
    if (!this.ctx || !this.ambientGain || this.settings.muted || this.settings.ambientVolume <= 0.01) {
      return;
    }
    const p = this.lastParams;
    // Yağmur veya karda kuş / gece böceği çalma.
    if (p.weather === 'rain' || p.weather === 'snow') return;

    const zoomClose = clamp((p.zoom - 0.3) / (2.2 - 0.3), 0, 1);
    const calmness = clamp(1 - p.trafficIntensity * 0.72, 0.2, 1);

    try {
      if (!p.isNight) {
        // Gündüz: sakin park/doğa kuş ezgisi (sakin ve yakın/orta zoom'da hafifçe duyulur)
        const level = (0.008 + zoomClose * 0.009) * calmness;
        if (level < 0.003) return;
        this.triggerBirdMotif(this.ctx, this.ambientGain, level);
      } else if (p.trafficIntensity < 0.65) {
        // Gece: çok hafif, huzurlu uzak gece cırcır tınısı
        const level = (0.004 + zoomClose * 0.004) * calmness;
        if (level < 0.002) return;
        this.triggerNightCricket(this.ctx, this.ambientGain, level);
      }
    } catch {
      // yoksay
    }
  }

  private triggerBirdMotif(ctx: AudioContext, dest: AudioNode, peakGain: number): void {
    const motif = BIRD_MOTIFS[Math.floor(Math.random() * BIRD_MOTIFS.length)];
    const transpose = 0.92 + Math.random() * 0.16;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 3900;
    filter.connect(dest);

    let cursor = ctx.currentTime + 0.03;
    let lastOsc: OscillatorNode | null = null;
    for (const note of motif) {
      const osc = ctx.createOscillator();
      const env = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(note.f0 * transpose, cursor);
      osc.frequency.exponentialRampToValueAtTime(note.f1 * transpose, cursor + note.dur);

      env.gain.setValueAtTime(0.0001, cursor);
      env.gain.exponentialRampToValueAtTime(peakGain, cursor + note.dur * 0.28);
      env.gain.exponentialRampToValueAtTime(0.0001, cursor + note.dur);

      osc.connect(env);
      env.connect(filter);

      osc.start(cursor);
      osc.stop(cursor + note.dur + 0.02);
      lastOsc = osc;
      cursor += note.dur + note.gap;
    }
    if (lastOsc) {
      lastOsc.onended = () => {
        try {
          filter.disconnect();
        } catch {
          // yoksay
        }
      };
    }
  }

  private triggerNightCricket(ctx: AudioContext, dest: AudioNode, peakGain: number): void {
    const now = ctx.currentTime + 0.03;
    const carrierHz = 3650 + Math.random() * 350;
    const pulses = 3;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = carrierHz;
    filter.Q.value = 3.5;
    filter.connect(dest);

    let lastOsc: OscillatorNode | null = null;
    for (let i = 0; i < pulses; i++) {
      const t = now + i * 0.095;
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(carrierHz, t);

      env.gain.setValueAtTime(0.0001, t);
      env.gain.exponentialRampToValueAtTime(peakGain, t + 0.018);
      env.gain.exponentialRampToValueAtTime(0.0001, t + 0.068);

      osc.connect(env);
      env.connect(filter);
      osc.start(t);
      osc.stop(t + 0.08);
      lastOsc = osc;
    }
    if (lastOsc) {
      lastOsc.onended = () => {
        try {
          filter.disconnect();
        } catch {
          // yoksay
        }
      };
    }
  }

  /**
   * Modern arayüz ve kent inşaat efektlerini tık/patlama olmadan prosedürel olarak çalar.
   */
  play(sfx: ModernSfxId): void {
    if (!this.isSupported()) return;
    if (this.settings.muted || this.settings.masterVolume <= 0.001 || this.settings.sfxVolume <= 0.001) {
      return;
    }

    // Cooldown kontrolü: seri araç sürüklemelerinde ses yığılmasını önler.
    const now = nowMs();
    const minGap = SFX_COOLDOWN_MS[sfx] ?? 40;
    const prev = this.lastPlayedAt.get(sfx) ?? -Infinity;
    if (now - prev < minGap) return;

    if (!this.ctx) {
      this.unlock();
    }
    if (!this.ctx || !this.sfxGain || this.ctx.state !== 'running') {
      return;
    }

    this.lastPlayedAt.set(sfx, now);

    try {
      const ctx = this.ctx;
      const dest = this.sfxGain;
      const t = ctx.currentTime + 0.003;

      switch (sfx) {
        case 'click':
          this.sfxClick(ctx, dest, t);
          break;
        case 'tab':
          this.sfxTab(ctx, dest, t);
          break;
        case 'road':
          this.sfxRoad(ctx, dest, t);
          break;
        case 'zone':
          this.sfxZone(ctx, dest, t);
          break;
        case 'build':
          this.sfxBuild(ctx, dest, t);
          break;
        case 'bulldoze':
          this.sfxBulldoze(ctx, dest, t);
          break;
        case 'pipe':
          this.sfxPipe(ctx, dest, t);
          break;
        case 'power':
          this.sfxPower(ctx, dest, t);
          break;
        case 'transit':
          this.sfxTransit(ctx, dest, t);
          break;
        case 'milestone':
          this.sfxMilestone(ctx, dest, t);
          break;
        case 'photo':
          this.sfxPhoto(ctx, dest, t);
          break;
        case 'disaster':
          this.sfxDisaster(ctx, dest, t);
          break;
        case 'siren':
          this.sfxSiren(ctx, dest, t);
          break;
        case 'error':
          this.sfxError(ctx, dest, t);
          break;
        case 'undo':
          this.sfxUndo(ctx, dest, t);
          break;
      }
    } catch {
      // Ses sentez hatasını sessizce yakala.
    }
  }

  /** Tek bir tık/patlamasız osilatör sesi yardımcısı. */
  private playTone(
    ctx: AudioContext,
    dest: AudioNode,
    opts: {
      type: OscillatorType;
      fStart: number;
      fEnd?: number;
      start: number;
      attack: number;
      dur: number;
      gain: number;
      lowpassHz?: number;
    },
  ): void {
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = opts.type;

    const fStart = Math.max(20, opts.fStart);
    const fEnd = Math.max(20, opts.fEnd ?? opts.fStart);
    osc.frequency.setValueAtTime(fStart, opts.start);
    if (Math.abs(fEnd - fStart) > 0.5) {
      osc.frequency.exponentialRampToValueAtTime(fEnd, opts.start + opts.dur);
    }

    const peak = Math.max(0.0002, opts.gain);
    const attackEnd = opts.start + Math.max(0.003, Math.min(opts.attack, opts.dur * 0.5));
    const endAt = opts.start + Math.max(0.015, opts.dur);

    env.gain.setValueAtTime(0.0001, opts.start);
    env.gain.exponentialRampToValueAtTime(peak, attackEnd);
    env.gain.exponentialRampToValueAtTime(0.0001, endAt);

    let lp: BiquadFilterNode | null = null;
    if (opts.lowpassHz) {
      lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(opts.lowpassHz, opts.start);
      osc.connect(lp);
      lp.connect(env);
    } else {
      osc.connect(env);
    }

    env.connect(dest);
    osc.onended = () => {
      try {
        osc.disconnect();
        lp?.disconnect();
        env.disconnect();
      } catch {
        // yoksay
      }
    };
    osc.start(opts.start);
    osc.stop(endAt + 0.015);
  }

  /** Filtrelenmiş gürültü darbesi yardımcısı (asfalt, moloz, deklanşör, fırça). */
  private playNoiseBurst(
    ctx: AudioContext,
    dest: AudioNode,
    opts: {
      buffer: AudioBuffer;
      filterType: BiquadFilterType;
      fStart: number;
      fEnd?: number;
      q?: number;
      start: number;
      attack: number;
      dur: number;
      gain: number;
    },
  ): void {
    const src = ctx.createBufferSource();
    src.buffer = opts.buffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = opts.filterType;
    filter.frequency.setValueAtTime(Math.max(40, opts.fStart), opts.start);
    if (opts.fEnd && Math.abs(opts.fEnd - opts.fStart) > 1) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, opts.fEnd), opts.start + opts.dur);
    }
    filter.Q.setValueAtTime(opts.q ?? 1.0, opts.start);

    const env = ctx.createGain();
    const peak = Math.max(0.0002, opts.gain);
    const attackEnd = opts.start + Math.max(0.003, Math.min(opts.attack, opts.dur * 0.45));
    const endAt = opts.start + Math.max(0.015, opts.dur);

    env.gain.setValueAtTime(0.0001, opts.start);
    env.gain.exponentialRampToValueAtTime(peak, attackEnd);
    env.gain.exponentialRampToValueAtTime(0.0001, endAt);

    src.connect(filter);
    filter.connect(env);
    env.connect(dest);

    src.onended = () => {
      try {
        src.disconnect();
        filter.disconnect();
        env.disconnect();
      } catch {
        // yoksay
      }
    };
    const offset = Math.random() * Math.max(0.1, opts.buffer.duration - 0.5);
    src.start(opts.start, offset);
    src.stop(endAt + 0.015);
  }

  // 1. Zarif modern arayüz tıkı
  private sfxClick(ctx: AudioContext, dest: AudioNode, t: number): void {
    this.playTone(ctx, dest, {
      type: 'sine',
      fStart: 860,
      fEnd: 460,
      start: t,
      attack: 0.004,
      dur: 0.042,
      gain: 0.14,
    });
    this.playTone(ctx, dest, {
      type: 'triangle',
      fStart: 1620,
      fEnd: 1180,
      start: t,
      attack: 0.003,
      dur: 0.022,
      gain: 0.045,
      lowpassHz: 2600,
    });
  }

  // 2. Yumuşak sekme geçişi
  private sfxTab(ctx: AudioContext, dest: AudioNode, t: number): void {
    this.playTone(ctx, dest, {
      type: 'sine',
      fStart: 510,
      fEnd: 680,
      start: t,
      attack: 0.006,
      dur: 0.068,
      gain: 0.11,
    });
    this.playNoiseBurst(ctx, dest, {
      buffer: this.getSoftBuffer(ctx),
      filterType: 'bandpass',
      fStart: 1350,
      fEnd: 2150,
      q: 1.4,
      start: t,
      attack: 0.008,
      dur: 0.055,
      gain: 0.032,
    });
  }

  // 3. Asfalt tok serim
  private sfxRoad(ctx: AudioContext, dest: AudioNode, t: number): void {
    const jitter = 0.96 + Math.random() * 0.08;
    // Tok alt gövde
    this.playTone(ctx, dest, {
      type: 'sine',
      fStart: 148 * jitter,
      fEnd: 56 * jitter,
      start: t,
      attack: 0.006,
      dur: 0.115,
      gain: 0.24,
    });
    // İnce asfalt agrega dokusu
    this.playNoiseBurst(ctx, dest, {
      buffer: this.getPinkBuffer(ctx),
      filterType: 'bandpass',
      fStart: 560 * jitter,
      fEnd: 230 * jitter,
      q: 1.1,
      start: t + 0.004,
      attack: 0.008,
      dur: 0.125,
      gain: 0.15,
    });
  }

  // 4. Yumuşak imar boyama tınısı
  private sfxZone(ctx: AudioContext, dest: AudioNode, t: number): void {
    const note = ZONE_PENTATONIC_HZ[this.zoneNoteIndex % ZONE_PENTATONIC_HZ.length];
    this.zoneNoteIndex = (this.zoneNoteIndex + 1) % ZONE_PENTATONIC_HZ.length;

    // İpeksi pastel fırça hışırtısı
    this.playNoiseBurst(ctx, dest, {
      buffer: this.getSoftBuffer(ctx),
      filterType: 'bandpass',
      fStart: 1300,
      fEnd: 2300,
      q: 1.6,
      start: t,
      attack: 0.012,
      dur: 0.085,
      gain: 0.042,
    });
    // Yumuşak cam/marimba armoniği
    this.playTone(ctx, dest, {
      type: 'sine',
      fStart: note,
      fEnd: note * 1.006,
      start: t + 0.006,
      attack: 0.01,
      dur: 0.165,
      gain: 0.11,
    });
  }

  // 5. Modern yapı yerleşme akoru
  private sfxBuild(ctx: AudioContext, dest: AudioNode, t: number): void {
    const jitter = 0.985 + Math.random() * 0.03;
    // Sağlam mimari oturma vurgusu
    this.playTone(ctx, dest, {
      type: 'sine',
      fStart: 118 * jitter,
      fEnd: 52 * jitter,
      start: t,
      attack: 0.006,
      dur: 0.13,
      gain: 0.2,
    });
    // Modern sıcak add9 yerleşme akoru (C4 - G4 - D5 - E5)
    const chord = [261.63, 392.0, 587.33, 659.25];
    chord.forEach((hz, idx) => {
      const onset = t + 0.012 + idx * 0.018;
      this.playTone(ctx, dest, {
        type: idx < 2 ? 'triangle' : 'sine',
        fStart: hz * jitter,
        start: onset,
        attack: 0.012,
        dur: 0.34 - idx * 0.02,
        gain: idx === 0 ? 0.095 : 0.068,
        lowpassHz: 2400,
      });
    });
  }

  // 6. Tok yıkım / moloz
  private sfxBulldoze(ctx: AudioContext, dest: AudioNode, t: number): void {
    const jitter = 0.94 + Math.random() * 0.12;
    this.playTone(ctx, dest, {
      type: 'sine',
      fStart: 98 * jitter,
      fEnd: 34 * jitter,
      start: t,
      attack: 0.005,
      dur: 0.18,
      gain: 0.27,
    });
    this.playNoiseBurst(ctx, dest, {
      buffer: this.getPinkBuffer(ctx),
      filterType: 'lowpass',
      fStart: 1050 * jitter,
      fEnd: 170,
      q: 0.9,
      start: t,
      attack: 0.008,
      dur: 0.24,
      gain: 0.22,
    });
    // İkincil moloz oturması
    this.playNoiseBurst(ctx, dest, {
      buffer: this.getPinkBuffer(ctx),
      filterType: 'bandpass',
      fStart: 420 * jitter,
      fEnd: 160,
      q: 1.2,
      start: t + 0.075,
      attack: 0.012,
      dur: 0.19,
      gain: 0.11,
    });
  }

  // 7. Metalik su borusu tınısı
  private sfxPipe(ctx: AudioContext, dest: AudioNode, t: number): void {
    const jitter = 0.97 + Math.random() * 0.06;
    // Hafif metalik boru bağlantısı
    this.playTone(ctx, dest, {
      type: 'sine',
      fStart: 880 * jitter,
      fEnd: 855 * jitter,
      start: t,
      attack: 0.004,
      dur: 0.11,
      gain: 0.1,
    });
    this.playTone(ctx, dest, {
      type: 'sine',
      fStart: 1410 * jitter,
      fEnd: 1365 * jitter,
      start: t,
      attack: 0.003,
      dur: 0.075,
      gain: 0.052,
    });
    // Temiz su damlası kabarcık yükselişi
    this.playTone(ctx, dest, {
      type: 'sine',
      fStart: 390 * jitter,
      fEnd: 790 * jitter,
      start: t + 0.038,
      attack: 0.008,
      dur: 0.125,
      gain: 0.11,
    });
  }

  // 8. Hafif elektrik şebekesi tınısı
  private sfxPower(ctx: AudioContext, dest: AudioNode, t: number): void {
    const jitter = 0.98 + Math.random() * 0.04;
    // Yumuşak trafo enerjilenmesi
    this.playTone(ctx, dest, {
      type: 'triangle',
      fStart: 120 * jitter,
      fEnd: 124 * jitter,
      start: t,
      attack: 0.012,
      dur: 0.18,
      gain: 0.12,
      lowpassHz: 460,
    });
    // Temiz harmonik şebeke tınısı
    this.playTone(ctx, dest, {
      type: 'sine',
      fStart: 660 * jitter,
      fEnd: 990 * jitter,
      start: t + 0.01,
      attack: 0.008,
      dur: 0.16,
      gain: 0.095,
    });
    // Çok ince kıvılcım nefesi
    this.playNoiseBurst(ctx, dest, {
      buffer: this.getSoftBuffer(ctx),
      filterType: 'bandpass',
      fStart: 3200,
      fEnd: 1900,
      q: 2.2,
      start: t,
      attack: 0.004,
      dur: 0.045,
      gain: 0.055,
    });
  }

  // 9. Tramvay / otobüs modern çift tonlu çanı
  private sfxTransit(ctx: AudioContext, dest: AudioNode, t: number): void {
    const notes = [
      { hz: 659.25, onset: t, dur: 0.28 }, // E5
      { hz: 987.77, onset: t + 0.115, dur: 0.36 }, // B5
    ];
    for (const n of notes) {
      this.playTone(ctx, dest, {
        type: 'sine',
        fStart: n.hz,
        start: n.onset,
        attack: 0.005,
        dur: n.dur,
        gain: 0.13,
      });
      // Gerçekçi hafif metalik çan üst tonu (2.76x)
      this.playTone(ctx, dest, {
        type: 'sine',
        fStart: n.hz * 2.756,
        start: n.onset,
        attack: 0.003,
        dur: n.dur * 0.42,
        gain: 0.028,
      });
    }
  }

  // 10. Zarif modern başarı arpeji
  private sfxMilestone(ctx: AudioContext, dest: AudioNode, t: number): void {
    // Sıcak temel taban akoru (C4 + G4)
    this.playTone(ctx, dest, {
      type: 'triangle',
      fStart: 261.63,
      start: t,
      attack: 0.035,
      dur: 0.88,
      gain: 0.085,
      lowpassHz: 1100,
    });
    this.playTone(ctx, dest, {
      type: 'sine',
      fStart: 392.0,
      start: t + 0.02,
      attack: 0.035,
      dur: 0.84,
      gain: 0.065,
    });

    // Kristal maj9 yükselen arpej: C5 -> E5 -> G5 -> B5 -> D6
    const arp = [523.25, 659.25, 783.99, 987.77, 1174.66];
    arp.forEach((hz, idx) => {
      const onset = t + idx * 0.078;
      this.playTone(ctx, dest, {
        type: 'sine',
        fStart: hz,
        start: onset,
        attack: 0.01,
        dur: 0.52 - idx * 0.03,
        gain: 0.105,
      });
      this.playTone(ctx, dest, {
        type: 'triangle',
        fStart: hz * 2,
        start: onset + 0.004,
        attack: 0.008,
        dur: 0.24,
        gain: 0.024,
        lowpassHz: 3400,
      });
    });
  }

  // 11. Kamera deklanşör sesi (iki perdeli gerçekçi mekanik klik)
  private sfxPhoto(ctx: AudioContext, dest: AudioNode, t: number): void {
    // 1. Perde açılış: keskin ince metalik tık + gövde darbesi
    this.playNoiseBurst(ctx, dest, {
      buffer: this.getSoftBuffer(ctx),
      filterType: 'bandpass',
      fStart: 2650,
      fEnd: 1750,
      q: 1.8,
      start: t,
      attack: 0.003,
      dur: 0.024,
      gain: 0.22,
    });
    this.playTone(ctx, dest, {
      type: 'sine',
      fStart: 260,
      fEnd: 95,
      start: t,
      attack: 0.003,
      dur: 0.028,
      gain: 0.14,
    });

    // 2. Perde kapanış (+52ms): tiz net deklanşör kapanışı
    const closeAt = t + 0.052;
    this.playNoiseBurst(ctx, dest, {
      buffer: this.getSoftBuffer(ctx),
      filterType: 'bandpass',
      fStart: 3350,
      fEnd: 2100,
      q: 2.0,
      start: closeAt,
      attack: 0.003,
      dur: 0.03,
      gain: 0.18,
    });
    this.playTone(ctx, dest, {
      type: 'triangle',
      fStart: 420,
      fEnd: 165,
      start: closeAt,
      attack: 0.003,
      dur: 0.026,
      gain: 0.075,
      lowpassHz: 1400,
    });
  }

  // 12. Düşük sivil uyarı tonu (kulağı tırmalamayan ciddi iki nabız)
  private sfxDisaster(ctx: AudioContext, dest: AudioNode, t: number): void {
    const pulses = [t, t + 0.36];
    for (const onset of pulses) {
      this.playTone(ctx, dest, {
        type: 'triangle',
        fStart: 196,
        fEnd: 174.61,
        start: onset,
        attack: 0.035,
        dur: 0.31,
        gain: 0.17,
        lowpassHz: 620,
      });
      this.playTone(ctx, dest, {
        type: 'sine',
        fStart: 293.66,
        fEnd: 261.63,
        start: onset + 0.015,
        attack: 0.035,
        dur: 0.28,
        gain: 0.095,
      });
    }
  }

  // 12b. Uzaktan duyulan iki tonlu siren (yangın / suç bildirimi)
  private sfxSiren(ctx: AudioContext, dest: AudioNode, t: number): void {
    for (let k = 0; k < 4; k++) {
      const hz = k % 2 === 0 ? 440 : 587.33;
      this.playTone(ctx, dest, {
        type: 'triangle',
        fStart: hz,
        fEnd: hz,
        start: t + k * 0.26,
        attack: 0.03,
        dur: 0.25,
        gain: 0.075,
        lowpassHz: 1100,
      });
    }
  }

  // 13. Kısa yumuşak ret tonu
  private sfxError(ctx: AudioContext, dest: AudioNode, t: number): void {
    this.playTone(ctx, dest, {
      type: 'triangle',
      fStart: 335,
      fEnd: 265,
      start: t,
      attack: 0.006,
      dur: 0.075,
      gain: 0.13,
      lowpassHz: 1100,
    });
    this.playTone(ctx, dest, {
      type: 'triangle',
      fStart: 255,
      fEnd: 205,
      start: t + 0.068,
      attack: 0.006,
      dur: 0.088,
      gain: 0.11,
      lowpassHz: 950,
    });
  }

  // 14. Geri alma tıkı (yumuşak inen geri dönüş hissi)
  private sfxUndo(ctx: AudioContext, dest: AudioNode, t: number): void {
    this.playTone(ctx, dest, {
      type: 'sine',
      fStart: 670,
      fEnd: 395,
      start: t,
      attack: 0.005,
      dur: 0.09,
      gain: 0.125,
    });
    this.playNoiseBurst(ctx, dest, {
      buffer: this.getSoftBuffer(ctx),
      filterType: 'bandpass',
      fStart: 1850,
      fEnd: 950,
      q: 1.5,
      start: t,
      attack: 0.005,
      dur: 0.048,
      gain: 0.038,
    });
  }

  /** Motor kaynaklarını ve dinleyicileri temizler (test/unmount için güvenli). */
  dispose(): void {
    this.stopAmbience();
    this.removeAutoUnlock();
    this.listeners.clear();
    if (this.ctx) {
      try {
        void this.ctx.close();
      } catch {
        // yoksay
      }
      this.ctx = null;
      this.masterGain = null;
      this.ambientGain = null;
      this.sfxGain = null;
      this.pinkNoiseBuffer = null;
      this.softNoiseBuffer = null;
    }
  }
}

export const modernSound = new ModernSoundEngine();
