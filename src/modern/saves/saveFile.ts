// Kentora — kaydı dosyaya aktarma ve dosyadan güvenle okuma.
//
// Dosya düz JSON'dur; hiçbir bölümü çalıştırılmaz ya da HTML olarak eklenmez. İçe aktarma sırası:
// boyut → JSON → biçim/sürüm → alan tipleri ve ızgara boyutları → oyunu kurup birkaç gün deneme simülasyonu.
// Herhangi bir adım başarısızsa oyuna ve depoya hiçbir şey yazılmaz.

import { ModernGame } from '../sim/modernGame';
import { cleanName, SaveError, safeThumb, type SaveMeta } from './saveTypes';

export const SAVE_FILE_FORMAT = 'kentora-save';
export const SAVE_FILE_VERSION = 1;
/** Gerçek kayıtlar 1–3 MB'tır; daha büyüğü okunmadan reddedilir. */
export const MAX_SAVE_FILE_BYTES = 24 * 1024 * 1024;

export interface ImportedSave {
  name: string;
  thumb?: string;
  payload: string;
  game: ModernGame;
}

export function buildSaveFile(meta: Pick<SaveMeta, 'name' | 'savedAt' | 'thumb'>, payload: string): string {
  const head = JSON.stringify({
    format: SAVE_FILE_FORMAT,
    version: SAVE_FILE_VERSION,
    name: meta.name,
    savedAt: new Date(meta.savedAt).toISOString(),
    ...(meta.thumb ? { thumb: meta.thumb } : {}),
  });
  // Şehir verisi zaten JSON metnidir; yeniden ayrıştırmadan son alana yerleştirilir.
  return `${head.slice(0, -1)},"game":${payload}}`;
}

export function saveFileName(meta: Pick<SaveMeta, 'name' | 'date'>): string {
  const slug =
    meta.name
      .toLowerCase()
      .replace(/ı/g, 'i')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'city';
  const { y, m, d } = meta.date;
  return `kentora-${slug}-${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}.json`;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Oyun kurucusunun varsayılan atamadığı, her kayıtta bulunması gereken alanlar. */
const NUMBER_FIELDS = [
  'seed', 'rngState', 'tick', 'speed', 'money', 'netMonthly', 'lastMonthlyIncome', 'lastMonthlyExpense', 'pop', 'jobs',
  'employed', 'unemployed', 'happiness', 'landValueAvg', 'educationRate', 'powerProdMW', 'powerUseMW', 'waterProdM3',
  'waterUseM3', 'sewageCapM3', 'sewageUseM3', 'garbageCap', 'garbageUse', 'nextBuildingId', 'nextCurveId',
  'tilePurchaseCredits', 'milestoneIdx', 'nextFeedId',
] as const;
const ARRAY_FIELDS = ['buildings', 'curves', 'citizenFeed', 'history'] as const;
const OPTIONAL_ARRAY_FIELDS = ['loans', 'financeHistory', 'transitLines', 'districts'] as const;
const GRID_REQUIRED = [
  'terrain', 'height', 'wind', 'oil', 'ore', 'fertile', 'road', 'roadDir', 'zone', 'powerLine', 'pipe', 'powered',
  'watered', 'sewaged', 'traffic', 'pollution', 'noise', 'landValue', 'healthCov', 'fireCov', 'policeCov', 'eduCov',
] as const;
const BUILDING_NUMBERS = ['id', 'x', 'y', 'w', 'h', 'level', 'occupants', 'maxOccupants', 'workers', 'maxWorkers', 'construction'] as const;

const B64_RE = /^[A-Za-z0-9+/]*={0,2}$/;
const COLOR_RE = /^(?:#[0-9a-fA-F]{3,8}|(?:rgb|rgba|hsl|hsla)\([\d\s.,%/-]+\))$/;
const MAX_NODES = 2_000_000;

function bad(detail: string): never {
  throw new SaveError('corrupt', detail);
}

function finite(o: Obj, key: string, where = ''): number {
  const v = o[key];
  if (typeof v !== 'number' || !Number.isFinite(v)) bad(`${where}${key}`);
  return v as number;
}

/** Ağaçtaki her değeri gezer: tehlikeli anahtarlar, aşırı derinlik/boyut ve stil değerine sızabilecek renkler. */
function scan(root: unknown): void {
  const stack: { v: unknown; depth: number }[] = [{ v: root, depth: 0 }];
  let nodes = 0;
  while (stack.length) {
    const { v, depth } = stack.pop()!;
    if (++nodes > MAX_NODES || depth > 24) bad('yapı çok büyük');
    if (Array.isArray(v)) {
      for (const x of v) if (typeof x === 'object' && x !== null) stack.push({ v: x, depth: depth + 1 });
    } else if (isObj(v)) {
      for (const k of Object.keys(v)) {
        if (k === '__proto__' || k === 'constructor' || k === 'prototype') bad(k);
        const x = v[k];
        if (k === 'color' && (typeof x !== 'string' || !COLOR_RE.test(x))) bad('color');
        if (typeof x === 'object' && x !== null) stack.push({ v: x, depth: depth + 1 });
      }
    }
  }
}

/** İsteğe bağlı olay, taksi ve su kalitesi durumu: çizim ve arayüz bu alanları denetlemeden kullanır. */
function checkCityEvents(data: Obj, w: number, h: number): void {
  const nums = (o: unknown, keys: readonly string[], where: string): Obj => {
    if (!isObj(o)) bad(where);
    for (const k of keys) finite(o as Obj, k, `${where}.`);
    return o as Obj;
  };
  const list = (o: Obj, key: string, where: string, max: number): unknown[] => {
    const v = o[key];
    if (!Array.isArray(v) || v.length > max) bad(`${where}.${key}`);
    return v as unknown[];
  };
  const area = (o: Obj, where: string): void => {
    const [x, y, bw, bh] = [o.x, o.y, o.w, o.h] as number[];
    if (x < 0 || y < 0 || bw < 1 || bh < 1 || x + bw > w || y + bh > h) bad(`${where}.x`);
  };
  const unit = (v: unknown, where: string): Obj => {
    const u = nums(v, ['stationId', 'departTick', 'days'], where);
    const path = list(u, 'path', where, w * h);
    if (path.length === 0 || !path.every((c) => Number.isInteger(c) && (c as number) >= 0 && (c as number) < w * h)) bad(`${where}.path`);
    return u;
  };
  const kind = (o: Obj, where: string): void => {
    if (o.kind !== 'fire' && o.kind !== 'crime') bad(`${where}.kind`);
  };

  if (data.emergencies !== undefined) {
    const em = nums(data.emergencies, ['nextId'], 'emergencies');
    const month = ['year', 'month', 'fires', 'extinguished', 'destroyed', 'crimes', 'solved', 'escaped'] as const;
    nums(em.current, month, 'emergencies.current');
    for (const m of list(em, 'history', 'emergencies', 1200)) nums(m, month, 'emergencies.history');
    for (const v of list(em, 'incidents', 'emergencies', w * h)) {
      const i = nums(v, ['id', 'flavor', 'buildingId', 'x', 'y', 'w', 'h', 'startTick', 'intensity', 'damage'], 'incident');
      kind(i, 'incident');
      area(i, 'incident');
      if (typeof i.defId !== 'string' || !['waiting', 'enroute', 'working'].includes(i.phase as string)) bad('incident.phase');
      if (i.unit !== undefined) unit(i.unit, 'incident.unit');
      else if (i.phase !== 'waiting') bad('incident.unit');
    }
    for (const v of list(em, 'returning', 'emergencies', w * h)) kind(unit(v, 'returning'), 'returning');
    for (const v of list(em, 'recent', 'emergencies', 1200)) {
      const r = nums(v, ['id', 'flavor', 'tick', 'x', 'y', 'damage'], 'recent');
      kind(r, 'recent');
      if (typeof r.defId !== 'string' || typeof r.outcome !== 'string') bad('recent.outcome');
    }
    for (const v of list(em, 'scars', 'emergencies', 1200)) nums(v, ['x', 'y', 'untilTick'], 'scar');
    for (const v of list(em, 'ruins', 'emergencies', w * h)) area(nums(v, ['x', 'y', 'w', 'h', 'untilTick'], 'ruin'), 'ruin');
  }
  if (data.taxi !== undefined) {
    const tx = nums(data.taxi, ['fleet', 'passengers', 'fares', 'upkeep', 'fleetCost', 'carCut'], 'taxi');
    for (const d of list(tx, 'depots', 'taxi', w * h)) nums(d, ['id', 'fleet', 'passengers', 'capacity', 'fares', 'upkeep'], 'taxi.depot');
    if (!list(tx, 'history', 'taxi', 1200).every((n) => typeof n === 'number' && Number.isFinite(n))) bad('taxi.history');
  }
  if (data.waterQuality !== undefined) {
    const wq = nums(data.waterQuality, ['supplyPollution', 'affected', 'sick'], 'waterQuality');
    if (typeof wq.pol !== 'string' || wq.pol.length !== Math.ceil((w * h) / 3) * 4 || !B64_RE.test(wq.pol)) bad('waterQuality.pol');
  }
}

function checkGame(data: unknown): Obj {
  if (!isObj(data)) throw new SaveError('notSave');
  if (data.mode !== 'modern') throw new SaveError('notSave');
  if (data.version !== 1) throw new SaveError('version');
  scan(data);

  if (typeof data.mapId !== 'string' || typeof data.cityName !== 'string') bad('mapId');
  data.cityName = cleanName(data.cityName, 40) || 'Kentora';
  if (typeof data.paused !== 'boolean') bad('paused');
  if (data.customMapId !== undefined && typeof data.customMapId !== 'string') bad('customMapId');
  for (const k of NUMBER_FIELDS) finite(data, k);
  for (const k of ARRAY_FIELDS) if (!Array.isArray(data[k])) bad(k);
  for (const k of OPTIONAL_ARRAY_FIELDS) if (data[k] !== undefined && !Array.isArray(data[k])) bad(k);
  if (![0, 1, 2, 3].includes(data.speed as number)) bad('speed');
  if (!isObj(data.options)) bad('options');
  if (!isObj(data.date)) bad('date');
  const date = data.date as Obj;
  const m = finite(date, 'm', 'date.');
  const d = finite(date, 'd', 'date.');
  finite(date, 'y', 'date.');
  if (m < 1 || m > 12 || d < 1 || d > 31) bad('date');
  if (!isObj(data.demand)) bad('demand');
  for (const k of ['res', 'com', 'ind', 'office']) finite(data.demand as Obj, k, 'demand.');

  if (!isObj(data.grid)) bad('grid');
  const g = data.grid as Obj;
  const dim = (k: string, lo: number, hi: number): number => {
    const v = finite(g, k, 'grid.');
    if (!Number.isInteger(v) || v < lo || v > hi) bad(`grid.${k}`);
    return v;
  };
  const w = dim('w', 16, 512);
  const h = dim('h', 16, 512);
  const cols = dim('tileCols', 1, 64);
  const rows = dim('tileRows', 1, 64);
  const ts = dim('tileSize', 1, 512);
  if (cols * ts < w || rows * ts < h) bad('grid.tileSize');
  const b64 = (k: string, bytes: number, required: boolean): void => {
    const v = g[k];
    if (v === undefined && !required) return;
    if (typeof v !== 'string' || v.length !== Math.ceil(bytes / 3) * 4 || !B64_RE.test(v)) bad(`grid.${k}`);
  };
  for (const k of GRID_REQUIRED) b64(k, w * h, true);
  for (const k of ['roadElev', 'roadX', 'roadXMeta', 'district']) b64(k, w * h, false);
  b64('unlockedTiles', cols * rows, true);
  b64('occ', w * h * 4, true);

  const buildings = data.buildings as unknown[];
  if (buildings.length > w * h) bad('buildings');
  const ids = new Set<number>();
  for (const b of buildings) {
    if (!isObj(b) || typeof b.defId !== 'string' || typeof b.zone !== 'string' || !Array.isArray(b.alerts)) bad('building');
    const o = b as Obj;
    for (const k of BUILDING_NUMBERS) finite(o, k, 'building.');
    const [x, y, bw, bh] = [o.x, o.y, o.w, o.h] as number[];
    if (x < 0 || y < 0 || bw < 1 || bh < 1 || x + bw > w || y + bh > h) bad('building.x');
    if (ids.has(o.id as number)) bad('building.id');
    ids.add(o.id as number);
  }
  for (const f of data.citizenFeed as unknown[]) if (!isObj(f) || !isObj(f.date)) bad('citizenFeed');

  checkCityEvents(data, w, h);

  if (!isObj(data.externals)) bad('externals');
  const ext = data.externals as Obj;
  for (const k of ['highwayEntry', 'railEntry', 'seaLane']) if (!Array.isArray(ext[k])) bad(`externals.${k}`);
  if (!isObj(ext.starterAnchor)) bad('externals.starterAnchor');
  finite(ext.starterAnchor as Obj, 'x');
  finite(ext.starterAnchor as Obj, 'y');
  return data;
}

/** Oyunun kendi yükleyicisiyle kurar ve bir kopyasını birkaç gün ilerletir; bozuk veri burada yakalanır. */
function tryGame(payload: string): ModernGame {
  try {
    const probe = ModernGame.fromJSON(payload);
    probe.stepDays(3);
    probe.serialize();
    const s = probe.state;
    if (![s.money, s.pop, s.happiness, s.powerUseMW, s.waterUseM3].every(Number.isFinite)) bad('simülasyon');
    return ModernGame.fromJSON(payload);
  } catch (err) {
    if (err instanceof SaveError) throw err;
    throw new SaveError('corrupt', (err as Error)?.message);
  }
}

/** Dosya metnini doğrular. Hatalar `SaveError` olarak fırlatılır. */
export function parseSaveFile(text: string): ImportedSave {
  if (text.length > MAX_SAVE_FILE_BYTES) throw new SaveError('tooLarge');
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SaveError('notSave');
  }
  if (!isObj(raw)) throw new SaveError('notSave');
  let name = '';
  let thumb: string | undefined;
  let gameData: unknown = raw;
  if (raw.format === SAVE_FILE_FORMAT) {
    if (typeof raw.version !== 'number' || raw.version > SAVE_FILE_VERSION || raw.version < 1) throw new SaveError('version');
    name = cleanName(raw.name);
    thumb = safeThumb(raw.thumb);
    gameData = raw.game;
  }
  const data = checkGame(gameData);
  const payload = JSON.stringify(data);
  const game = tryGame(payload);
  return { name: name || game.state.cityName, thumb, payload, game };
}

export async function readSaveFile(file: { size: number; text(): Promise<string> }): Promise<ImportedSave> {
  if (file.size > MAX_SAVE_FILE_BYTES) throw new SaveError('tooLarge');
  let text: string;
  try {
    text = await file.text();
  } catch (err) {
    throw new SaveError('corrupt', (err as Error)?.message);
  }
  return parseSaveFile(text);
}
