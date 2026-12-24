// Kentora — 3 Özgün Harita Üreticisi (Marmar Koyu, Dicleyaka Deltası, Bozdağ Vadisi).

import { Rng } from '../../sim/rng';
import {
  ROAD_TYPE_TO_CODE,
  TERRAIN_FOREST,
  TERRAIN_GRASS,
  TERRAIN_ROCK,
  TERRAIN_SAND,
  TERRAIN_WATER,
  type ModernExternalConnections,
  type ModernGrid,
  type ModernMapId,
  type ModernRoadCurve,
  type ModernRoadType,
} from './types';
import { featherPlateau, gradeRoadCells, rampShorelines } from './terrain';

export const MODERN_GRID_SIZE = 150;
export const MODERN_TILE_COLS = 5;
export const MODERN_TILE_ROWS = 5;
export const MODERN_TILE_SIZE = 30; // 5 * 30 = 150 (5×5 = 25 harita karesi)

// Hızlı deterministik 2B değer gürültüsü (bağımsız, sıfır tahsisatlı).
function hash2d(ix: number, iy: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

function valueNoise2d(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = smoothstep(x - ix);
  const fy = smoothstep(y - iy);
  const v00 = hash2d(ix, iy, seed);
  const v10 = hash2d(ix + 1, iy, seed);
  const v01 = hash2d(ix, iy + 1, seed);
  const v11 = hash2d(ix + 1, iy + 1, seed);
  const a = v00 + (v10 - v00) * fx;
  const b = v01 + (v11 - v01) * fx;
  return a + (b - a) * fy;
}

function fbm2d(x: number, y: number, seed: number): number {
  return (
    valueNoise2d(x, y, seed) * 0.58 +
    valueNoise2d(x * 2.03 + 17.3, y * 2.03 + 9.1, seed ^ 0x9e3779b9) * 0.28 +
    valueNoise2d(x * 4.11 + 5.7, y * 4.11 + 31.4, seed ^ 0x85ebca6b) * 0.14
  );
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/** Sırt (ridged) gürültüsü: keskin dağ sırtları ve vadiler için 0..1. */
function ridgedNoise(x: number, y: number, seed: number): number {
  const v = 1 - Math.abs(fbm2d(x, y, seed) * 2 - 1);
  return v * v;
}

/** Yumuşak Gauss tepe (merkezde amp, yarıçapta ~%37). */
function hillBump(x: number, y: number, cx: number, cy: number, r: number, amp: number): number {
  const d2 = ((x - cx) * (x - cx) + (y - cy) * (y - cy)) / (r * r);
  return d2 > 9 ? 0 : amp * Math.exp(-d2);
}

/** Harita kabartmasını son haline getirir: kıyı rampası, yumuşak başlangıç platosu, yol tesviyesi. */
function finalizeRelief(
  grid: ModernGrid,
  pad: { x: number; y: number; r: number },
  paint: () => void,
  curves: ModernRoadCurve[],
): void {
  rampShorelines(grid, 6);
  clearFlatStarterPad(grid, pad.x, pad.y, pad.r);
  featherPlateau(grid, pad.x, pad.y, pad.r, 9, 95);
  paint();
  gradeRoadCells(
    grid,
    curves.map((c) => c.cells),
  );
}

function clamp100(v: number): number {
  return v < 0 ? 0 : v > 100 ? 100 : Math.round(v);
}

export function createEmptyModernGrid(unlockAllTiles = false): ModernGrid {
  const w = MODERN_GRID_SIZE;
  const h = MODERN_GRID_SIZE;
  const len = w * h;
  const tileCount = MODERN_TILE_COLS * MODERN_TILE_ROWS;
  const unlockedTiles = new Uint8Array(tileCount);

  if (unlockAllTiles) {
    unlockedTiles.fill(1);
  } else {
    // Merkez 2×2 kare başlangıçta açık ((1,1)–(2,2): 60×60 karo: x ∈ [30..89], y ∈ [30..89]).
    for (let ty = 1; ty <= 2; ty++) {
      for (let tx = 1; tx <= 2; tx++) {
        unlockedTiles[ty * MODERN_TILE_COLS + tx] = 1;
      }
    }
  }

  const occ = new Int32Array(len);
  occ.fill(-1);

  return {
    w,
    h,
    tileCols: MODERN_TILE_COLS,
    tileRows: MODERN_TILE_ROWS,
    tileSize: MODERN_TILE_SIZE,
    unlockedTiles,
    terrain: new Uint8Array(len),
    height: new Uint8Array(len),
    wind: new Uint8Array(len),
    oil: new Uint8Array(len),
    ore: new Uint8Array(len),
    fertile: new Uint8Array(len),
    road: new Uint8Array(len),
    roadDir: new Uint8Array(len),
    roadElev: new Uint8Array(len),
    roadX: new Uint8Array(len),
    roadXMeta: new Uint8Array(len),
    zone: new Uint8Array(len),
    powerLine: new Uint8Array(len),
    pipe: new Uint8Array(len),
    powered: new Uint8Array(len),
    watered: new Uint8Array(len),
    sewaged: new Uint8Array(len),
    traffic: new Uint8Array(len),
    pollution: new Uint8Array(len),
    noise: new Uint8Array(len),
    landValue: new Uint8Array(len),
    district: new Uint8Array(len),
    healthCov: new Uint8Array(len),
    fireCov: new Uint8Array(len),
    policeCov: new Uint8Array(len),
    eduCov: new Uint8Array(len),
    occ,
  };
}

export interface GeneratedModernMap {
  grid: ModernGrid;
  externals: ModernExternalConnections;
  curves: ModernRoadCurve[];
  nextCurveId: number;
}

function paintRoadSegment(
  grid: ModernGrid,
  curves: ModernRoadCurve[],
  nextCurveIdRef: { id: number },
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  roadType: ModernRoadType,
  oneWayDir = 0,
  clearToGrass = false,
  curveStart?: { x: number; y: number },
  curveEnd?: { x: number; y: number },
): void {
  const code = ROAD_TYPE_TO_CODE[roadType];
  const cells: number[] = [];
  const dx = Math.sign(x1 - x0);
  const dy = Math.sign(y1 - y0);
  const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));

  for (let i = 0; i <= steps; i++) {
    const x = x0 + dx * i;
    const y = y0 + dy * i;
    if (x < 0 || y < 0 || x >= grid.w || y >= grid.h) continue;
    const idx = y * grid.w + x;
    if (clearToGrass && grid.terrain[idx] !== TERRAIN_WATER) {
      grid.terrain[idx] = TERRAIN_GRASS;
    } else if (grid.terrain[idx] === TERRAIN_FOREST || grid.terrain[idx] === TERRAIN_ROCK) {
      grid.terrain[idx] = TERRAIN_GRASS;
    }
    grid.road[idx] = code;
    grid.roadDir[idx] = oneWayDir;
    // Su üstündeki hazır otoyol karoları köprüdür (+1 kot; kıyıda zemine 1 kademe rampa)
    grid.roadElev[idx] = grid.terrain[idx] === TERRAIN_WATER ? 1 : 0;
    cells.push(idx);
  }

  if (cells.length > 0) {
    const p0 = curveStart ?? { x: x0, y: y0 };
    const p2 = curveEnd ?? { x: x1, y: y1 };
    curves.push({
      id: nextCurveIdRef.id++,
      roadType,
      points: [
        { x: p0.x, y: p0.y },
        { x: (p0.x + p2.x) * 0.5, y: (p0.y + p2.y) * 0.5 },
        { x: p2.x, y: p2.y },
      ],
      cells,
      oneWayDir: roadType === 'road_2l_oneway' || roadType === 'highway_ramp' ? oneWayDir : undefined,
    });
  }
}

function addSandShorelines(grid: ModernGrid): void {
  const { w, h, terrain } = grid;
  const toSand: number[] = [];
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x;
      if (terrain[idx] === TERRAIN_WATER || terrain[idx] === TERRAIN_ROCK) continue;
      if (
        terrain[idx - 1] === TERRAIN_WATER ||
        terrain[idx + 1] === TERRAIN_WATER ||
        terrain[idx - w] === TERRAIN_WATER ||
        terrain[idx + w] === TERRAIN_WATER
      ) {
        toSand.push(idx);
      }
    }
  }
  for (let i = 0; i < toSand.length; i++) {
    terrain[toSand[i]] = TERRAIN_SAND;
  }
}

function clearFlatStarterPad(grid: ModernGrid, cx: number, cy: number, radius: number): void {
  const { w, h, terrain, height } = grid;
  for (let y = Math.max(1, cy - radius); y <= Math.min(h - 2, cy + radius); y++) {
    for (let x = Math.max(1, cx - radius); x <= Math.min(w - 2, cx + radius); x++) {
      const idx = y * w + x;
      if (terrain[idx] !== TERRAIN_WATER) {
        terrain[idx] = TERRAIN_GRASS;
        height[idx] = 95;
      }
    }
  }
}

export interface CustomMapGridLayers {
  w?: number;
  h?: number;
  terrain: Uint8Array;
  height: Uint8Array;
  wind?: Uint8Array;
  oil?: Uint8Array;
  ore?: Uint8Array;
  fertile?: Uint8Array;
  road?: Uint8Array;
  roadDir?: Uint8Array;
  roadElev?: Uint8Array;
  roadX?: Uint8Array;
  roadXMeta?: Uint8Array;
  externals?: ModernExternalConnections;
  curves?: ModernRoadCurve[];
}

export function hydrateCustomModernMap(
  layers: CustomMapGridLayers,
  unlockAllTiles = false,
): GeneratedModernMap {
  const customW = layers.w && layers.w > 0 ? layers.w : MODERN_GRID_SIZE;
  const customH = layers.h && layers.h > 0 ? layers.h : MODERN_GRID_SIZE;
  const grid = createEmptyModernGrid(unlockAllTiles);
  if (customW !== grid.w || customH !== grid.h) {
    const cLen = customW * customH;
    const isLegacy144 = customW === 144 && customH === 144;
    const tileCols = isLegacy144 ? 4 : MODERN_TILE_COLS;
    const tileRows = isLegacy144 ? 4 : MODERN_TILE_ROWS;
    const tileSize = Math.max(1, Math.floor(customW / tileCols));
    const unlockedTiles = new Uint8Array(tileCols * tileRows);
    if (unlockAllTiles) {
      unlockedTiles.fill(1);
    } else {
      for (let ty = 1; ty <= 2 && ty < tileRows; ty++) {
        for (let tx = 1; tx <= 2 && tx < tileCols; tx++) {
          unlockedTiles[ty * tileCols + tx] = 1;
        }
      }
    }
    grid.w = customW;
    grid.h = customH;
    grid.tileCols = tileCols;
    grid.tileRows = tileRows;
    grid.tileSize = tileSize;
    grid.unlockedTiles = unlockedTiles;
    grid.terrain = new Uint8Array(cLen);
    grid.height = new Uint8Array(cLen);
    grid.wind = new Uint8Array(cLen);
    grid.oil = new Uint8Array(cLen);
    grid.ore = new Uint8Array(cLen);
    grid.fertile = new Uint8Array(cLen);
    grid.road = new Uint8Array(cLen);
    grid.roadDir = new Uint8Array(cLen);
    grid.roadElev = new Uint8Array(cLen);
    grid.roadX = new Uint8Array(cLen);
    grid.roadXMeta = new Uint8Array(cLen);
    grid.zone = new Uint8Array(cLen);
    grid.powerLine = new Uint8Array(cLen);
    grid.pipe = new Uint8Array(cLen);
    grid.powered = new Uint8Array(cLen);
    grid.watered = new Uint8Array(cLen);
    grid.sewaged = new Uint8Array(cLen);
    grid.traffic = new Uint8Array(cLen);
    grid.pollution = new Uint8Array(cLen);
    grid.noise = new Uint8Array(cLen);
    grid.landValue = new Uint8Array(cLen);
    grid.district = new Uint8Array(cLen);
    grid.healthCov = new Uint8Array(cLen);
    grid.fireCov = new Uint8Array(cLen);
    grid.policeCov = new Uint8Array(cLen);
    grid.eduCov = new Uint8Array(cLen);
    grid.occ = new Int32Array(cLen).fill(-1);
  }
  const { w, h } = grid;
  const len = w * h;

  grid.terrain.set(layers.terrain.subarray(0, len));
  grid.height.set(layers.height.subarray(0, len));

  if (layers.wind && layers.wind.length >= len) {
    grid.wind.set(layers.wind.subarray(0, len));
  } else {
    for (let i = 0; i < len; i++) {
      const elev = grid.height[i];
      grid.wind[i] =
        grid.terrain[i] === TERRAIN_WATER
          ? 78
          : clamp100(42 + Math.max(0, elev - 85) * 0.42);
    }
  }

  if (layers.oil && layers.oil.length >= len) grid.oil.set(layers.oil.subarray(0, len));
  if (layers.ore && layers.ore.length >= len) grid.ore.set(layers.ore.subarray(0, len));
  if (layers.fertile && layers.fertile.length >= len) {
    grid.fertile.set(layers.fertile.subarray(0, len));
  }
  if (layers.road && layers.road.length >= len) grid.road.set(layers.road.subarray(0, len));
  if (layers.roadDir && layers.roadDir.length >= len) {
    grid.roadDir.set(layers.roadDir.subarray(0, len));
  }
  if (layers.roadElev && layers.roadElev.length >= len) {
    grid.roadElev.set(layers.roadElev.subarray(0, len));
  }
  // İkinci yol katmanı (katlı kesişim) yalnızca altında ana yol varsa anlamlıdır
  if (layers.roadX && layers.roadXMeta && layers.roadX.length >= len && layers.roadXMeta.length >= len) {
    for (let i = 0; i < len; i++) {
      if (grid.road[i] === 0 || layers.roadX[i] === 0) continue;
      grid.roadX[i] = layers.roadX[i];
      grid.roadXMeta[i] = layers.roadXMeta[i];
    }
  }

  const curves: ModernRoadCurve[] = Array.isArray(layers.curves)
    ? layers.curves.map((c) => ({
        ...c,
        points: c.points.map((p) => ({ x: p.x, y: p.y })),
        cells: [...c.cells],
      }))
    : [];
  let maxCurveId = 0;
  for (let i = 0; i < curves.length; i++) {
    if (curves[i].id > maxCurveId) maxCurveId = curves[i].id;
  }
  const curveIdRef = { id: maxCurveId + 1 };

  const defaultAnchorX = Math.round(w * 0.4);
  const defaultHwY = Math.round(h * 0.27);
  const defaultAnchorY = defaultHwY + 16;

  // Özel haritada hiç yol çizilmediyse merkez otoyol + başlangıç bulvarını ekle
  let hasAnyRoad = false;
  for (let i = 0; i < len; i++) {
    if (grid.road[i] > 0) {
      hasAnyRoad = true;
      break;
    }
  }
  if (!hasAnyRoad) {
    clearFlatStarterPad(grid, defaultAnchorX, defaultAnchorY, 10);
    paintRoadSegment(grid, curves, curveIdRef, 0, defaultHwY, w - 1, defaultHwY, 'highway', 0, true);
    paintRoadSegment(
      grid,
      curves,
      curveIdRef,
      defaultAnchorX,
      defaultHwY + 1,
      defaultAnchorX,
      defaultHwY + 4,
      'highway_ramp',
      1,
      true,
      { x: defaultAnchorX, y: defaultHwY },
      { x: defaultAnchorX, y: defaultHwY + 5 },
    );
    paintRoadSegment(
      grid,
      curves,
      curveIdRef,
      defaultAnchorX,
      defaultHwY + 5,
      defaultAnchorX,
      defaultAnchorY + 2,
      'road_4l_tree',
      0,
      true,
    );
    paintRoadSegment(
      grid,
      curves,
      curveIdRef,
      defaultAnchorX - 10,
      defaultAnchorY,
      defaultAnchorX + 10,
      defaultAnchorY,
      'road_2l',
      0,
      true,
    );
  }

  const externals: ModernExternalConnections = layers.externals
    ? {
        highwayEntry: layers.externals.highwayEntry.map((p) => ({ ...p })),
        railEntry: layers.externals.railEntry.map((p) => ({ ...p })),
        seaLane: layers.externals.seaLane.map((p) => ({ ...p })),
        starterAnchor: { ...layers.externals.starterAnchor },
      }
    : {
        highwayEntry: [
          { x: 0, y: defaultHwY, edge: 'west', label: 'Batı Otoyol Bağlantısı' },
          { x: w - 1, y: defaultHwY, edge: 'east', label: 'Doğu Otoyol Bağlantısı' },
        ],
        railEntry: [
          { x: 0, y: Math.max(2, defaultHwY - 8), edge: 'west', label: 'Batı Demiryolu Hattı' },
          { x: w - 1, y: Math.max(2, defaultHwY - 8), edge: 'east', label: 'Doğu Demiryolu Hattı' },
        ],
        seaLane: [{ x: defaultAnchorX, y: h - 1, edge: 'south', label: 'Güney Deniz Yolu' }],
        starterAnchor: { x: defaultAnchorX, y: defaultAnchorY },
      };

  return {
    grid,
    externals,
    curves,
    nextCurveId: curveIdRef.id,
  };
}

export function generateModernMap(
  mapId: ModernMapId,
  seed: number,
  unlockAllTiles = false,
): GeneratedModernMap {
  const grid = createEmptyModernGrid(unlockAllTiles);
  const rng = new Rng(seed ^ (mapId === 'marmar_koyu' ? 0x11a3 : mapId === 'dicleyaka' ? 0x22b5 : 0x33c7));
  const s1 = rng.int(1, 0x7fffffff);
  const s2 = rng.int(1, 0x7fffffff);
  const s3 = rng.int(1, 0x7fffffff);
  const s4 = rng.int(1, 0x7fffffff);

  const { w, h, terrain, height, wind, oil, ore, fertile } = grid;
  const curves: ModernRoadCurve[] = [];
  const curveIdRef = { id: 1 };

  if (mapId === 'marmar_koyu') {
    // Marmar Koyu (150×150): kuzeyde tepeler + otoyol, merkez 2×2 [30..89] içinde düz yerleşim platosu ve erişilebilir körfez.
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = y * w + x;
        const n = fbm2d(x / 24, y / 24, s1);
        const detail = valueNoise2d(x / 10, y / 10, s2);
        const resNoise = fbm2d(x / 22, y / 22, s3);

        // Güney körfez kıyı çizgisi: başlangıç bulvarına (12–16 karo) erişilebilir doğal koy
        const bayCurve = Math.sin((x / w) * Math.PI) * 18;
        const covePeak = Math.exp(-Math.pow((x - 60) / 20, 2)) * 10;
        let shoreY = 100 - bayCurve - covePeak + (n - 0.5) * 7;
        if (x >= 46 && x <= 74 && shoreY < 71.5) {
          shoreY = 71.5;
        }
        if (x >= 56 && x <= 64 && shoreY > 73.5) {
          shoreY = 73.5;
        }

        if (y > shoreY) {
          terrain[idx] = TERRAIN_WATER;
          const depth = Math.min(60, (y - shoreY) * 2.2);
          height[idx] = clampByte(58 - depth);
          wind[idx] = clamp100(76 + detail * 20);
        } else {
          // Kuzeye doğru yükselen rüzgârlı tepeler + iç kesimde dalgalı yamaçlar + kıyıda burun tepeleri
          const northHill = Math.max(0, (34 - y) / 34);
          const rolling = fbm2d(x / 15 + 3.1, y / 15 + 7.7, s4);
          const ridges = ridgedNoise(x / 26, y / 26, s3 ^ 0x5bd1);
          const headland =
            hillBump(x, y, 18, 78, 12, 62) + hillBump(x, y, 132, 74, 13, 70) + hillBump(x, y, 104, 22, 14, 48);
          const elev =
            88 +
            Math.pow(northHill, 1.25) * (94 + ridges * 60) +
            (n - 0.5) * 36 +
            (rolling - 0.5) * 52 +
            headland +
            (detail - 0.5) * 10;
          height[idx] = clampByte(elev);

          if (elev > 182) {
            terrain[idx] = TERRAIN_ROCK;
          } else if (n > 0.62 && y < 82 && (y < 36 || x < 44 || x > 86)) {
            terrain[idx] = TERRAIN_FOREST;
          } else {
            terrain[idx] = TERRAIN_GRASS;
          }

          // Kıyı şeridi ve kuzey tepeleri yüksek rüzgâr potansiyeline sahip
          const coastBonus = Math.max(0, 1 - (shoreY - y) / 18) * 28;
          wind[idx] = clamp100(46 + northHill * 34 + coastBonus + (detail - 0.5) * 16);

          // Doğal kaynaklar
          if (resNoise > 0.6 && x > 76 && y > 44 && y < 86) {
            oil[idx] = clampByte((resNoise - 0.55) * 480);
          }
          if (elev > 145 && resNoise > 0.52) {
            ore[idx] = clampByte((resNoise - 0.45) * 420);
          }
          if (y > 46 && y < 84 && x < 64 && valueNoise2d(x / 18, y / 18, s4) > 0.5) {
            fertile[idx] = clampByte(110 + valueNoise2d(x / 14, y / 14, s4) * 130);
          }
        }
      }
    }

    addSandShorelines(grid);
    finalizeRelief(grid, { x: 60, y: 54, r: 10 }, () => {
      // Kuzeyden geçen ana otoyol + kuzey giriş kolu (4-yönlü kesintisiz bağlantı)
      paintRoadSegment(grid, curves, curveIdRef, 0, 40, w - 1, 40, 'highway', 0, true);
      paintRoadSegment(grid, curves, curveIdRef, 60, 0, 60, 39, 'highway', 1, true, { x: 60, y: 0 }, { x: 60, y: 40 });
      // Otoyol bağlantı rampası + başlangıç ağaçlı bulvarı + enine cadde
      paintRoadSegment(grid, curves, curveIdRef, 60, 41, 60, 44, 'highway_ramp', 1, true, { x: 60, y: 40 }, { x: 60, y: 45 });
      paintRoadSegment(grid, curves, curveIdRef, 60, 45, 60, 58, 'road_4l_tree', 0, true);
      paintRoadSegment(grid, curves, curveIdRef, 48, 56, 72, 56, 'road_2l', 0, true);
    }, curves);

    return {
      grid,
      externals: {
        highwayEntry: [
          { x: 0, y: 40, edge: 'west', label: 'Batı Otoyol Bağlantısı' },
          { x: w - 1, y: 40, edge: 'east', label: 'Doğu Otoyol Bağlantısı' },
          { x: 60, y: 0, edge: 'north', label: 'Kuzey Otoyol Bağlantısı' },
        ],
        railEntry: [
          { x: 0, y: 32, edge: 'west', label: 'Batı Demiryolu Hattı' },
          { x: w - 1, y: 32, edge: 'east', label: 'Doğu Demiryolu Hattı' },
        ],
        seaLane: [
          { x: 60, y: h - 1, edge: 'south', label: 'Marmar Deniz Yolu' },
        ],
        starterAnchor: { x: 60, y: 56 },
      },
      curves,
      nextCurveId: curveIdRef.id,
    };
  }

  if (mapId === 'dicleyaka') {
    // Dicleyaka Deltası (150×150): kuzeybatıdan güneydoğuya kıvrılan geniş nehir + delta adaları + verimli ovalar.
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = y * w + x;
        const n = fbm2d(x / 22, y / 22, s1);
        const detail = valueNoise2d(x / 11, y / 11, s2);
        const resNoise = fbm2d(x / 20, y / 20, s3);

        // Ana nehir ekseni (x ≈ 74..78 civarında açık merkezden geçer)
        const riverCenter = 56 + (y / h) * 48 + Math.sin(y / 19) * 9 + (n - 0.5) * 5;
        const distMain = Math.abs(x - riverCenter);

        // Delta kolu (y > 76'da ayrılarak verimli ada oluşturur)
        const branchT = Math.max(0, (y - 76) / 74);
        const branchCenter = riverCenter - branchT * 24 - Math.sin(branchT * Math.PI) * 6;
        const distBranch = y > 76 ? Math.abs(x - branchCenter) : 99;

        const isRiver = distMain < 4.4 || (y > 80 && distBranch < 3.1);

        if (isRiver) {
          terrain[idx] = TERRAIN_WATER;
          height[idx] = 52;
          wind[idx] = clamp100(48 + detail * 22);
        } else {
          const edgeRise = Math.max(0, Math.abs(x - 75) - 50) * 2.6;
          // Nehirden uzaklaştıkça yükselen taraçalar + kuzeyde alçak tepeler
          const terrace = Math.min(22, Math.max(0, Math.min(distMain, distBranch) - 6) * 0.55);
          const lowHills = (fbm2d(x / 14 + 11.3, y / 14 + 2.9, s4) - 0.5) * 30 * Math.max(0.35, 1 - y / 110);
          const elev =
            74 +
            terrace +
            edgeRise +
            lowHills +
            hillBump(x, y, 120, 22, 12, 46) +
            hillBump(x, y, 18, 112, 11, 38) +
            (n - 0.5) * 22 +
            (detail - 0.5) * 8;
          height[idx] = clampByte(elev);

          if (elev > 178) {
            terrain[idx] = TERRAIN_ROCK;
          } else if (n > 0.64 && distMain > 10 && (x < 36 || x > 104 || y < 32)) {
            terrain[idx] = TERRAIN_FOREST;
          } else {
            terrain[idx] = TERRAIN_GRASS;
          }

          wind[idx] = clamp100(38 + edgeRise * 0.6 + detail * 28);

          // Nehir boyunca çok verimli delta toprağı
          if (distMain < 20 || distBranch < 16) {
            fertile[idx] = clampByte(150 + (1 - Math.min(distMain, distBranch) / 20) * 100);
          }
          if (resNoise > 0.58 && (x < 44 || x > 100)) {
            oil[idx] = clampByte((resNoise - 0.52) * 460);
          }
          if (elev > 135 && resNoise > 0.55) {
            ore[idx] = clampByte((resNoise - 0.5) * 380);
          }
        }
      }
    }

    addSandShorelines(grid);
    finalizeRelief(grid, { x: 50, y: 54, r: 9 }, () => {
      // Kuzeyden doğu-batı otoyolu (nehir üstünden köprü ile kesintisiz geçer)
      paintRoadSegment(grid, curves, curveIdRef, 0, 40, w - 1, 40, 'highway', 0, false);
      // Batı yakada hazır kavşak + bulvar + enine başlangıç caddesi (4-yönlü tam bağlı)
      paintRoadSegment(grid, curves, curveIdRef, 50, 41, 50, 44, 'highway_ramp', 1, true, { x: 50, y: 40 }, { x: 50, y: 45 });
      paintRoadSegment(grid, curves, curveIdRef, 50, 45, 50, 58, 'road_4l_tree', 0, true);
      paintRoadSegment(grid, curves, curveIdRef, 40, 56, 60, 56, 'road_2l', 0, true);
    }, curves);

    return {
      grid,
      externals: {
        highwayEntry: [
          { x: 0, y: 40, edge: 'west', label: 'Batı Delta Otoyolu' },
          { x: w - 1, y: 40, edge: 'east', label: 'Doğu Delta Otoyolu' },
        ],
        railEntry: [
          { x: 24, y: 0, edge: 'north', label: 'Kuzey Demiryolu Hattı' },
          { x: 24, y: h - 1, edge: 'south', label: 'Güney Demiryolu Hattı' },
        ],
        seaLane: [
          { x: 104, y: h - 1, edge: 'south', label: 'Delta Nehir Ağzı' },
        ],
        starterAnchor: { x: 50, y: 56 },
      },
      curves,
      nextCurveId: curveIdRef.id,
    };
  }

  // Bozdağ Vadisi (150×150): doğu ve batıda yüksek maden/orman dağları, ortada vadi otoyolu ve dağ nehri.
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const n = fbm2d(x / 20, y / 20, s1);
      const detail = valueNoise2d(x / 10, y / 10, s2);
      const resNoise = fbm2d(x / 18, y / 18, s3);

      // Doğu vadi tabanından akan berrak dağ nehri (x ≈ 76..84 — başlangıç 2×2 [30..89] içinde erişilebilir!)
      const valleyRiverX = 80 + Math.sin(y / 22) * 4 + (n - 0.5) * 3.5;
      const distRiver = Math.abs(x - valleyRiverX);

      if (distRiver < 3.0) {
        terrain[idx] = TERRAIN_WATER;
        height[idx] = 64;
        wind[idx] = clamp100(52 + detail * 20);
      } else {
        // Batı (x < 36) ve Doğu (x > 104) sarp dağ sırtları + vadi yamaçlarında tepeler
        const westRidge = Math.min(1, Math.max(0, (36 - x) / 26));
        const eastRidge = Math.min(1, Math.max(0, (x - 104) / 30));
        const ridge = Math.max(westRidge, eastRidge);
        const crest = ridgedNoise(x / 13 + 4.2, y / 13 + 1.7, s4);
        const mountain = Math.pow(ridge, 1.35) * (70 + crest * crest * crest * 100);
        const hills =
          hillBump(x, y, 66, 24, 10, 78) +
          hillBump(x, y, 98, 40, 9, 64) +
          hillBump(x, y, 60, 108, 11, 70) +
          hillBump(x, y, 100, 118, 9, 58) +
          hillBump(x, y, 22, 64, 8, 40);
        const foothill = (fbm2d(x / 11 + 9.9, y / 11 + 3.3, s2 ^ 0x2c1b) - 0.5) * 30;
        const elev = 92 + mountain + hills + foothill + (n - 0.5) * 26 + (detail - 0.5) * 12;
        height[idx] = clampByte(elev);

        if (elev > 182) {
          terrain[idx] = TERRAIN_ROCK;
        } else if (
          (ridge > 0.14 && n > 0.42) ||
          (n > 0.62 && (x < 38 || x > 86))
        ) {
          terrain[idx] = TERRAIN_FOREST;
        } else {
          terrain[idx] = TERRAIN_GRASS;
        }

        // Vadi yamaçları ve sırtlar güçlü rüzgâr taşır
        wind[idx] = clamp100(48 + ridge * 46 + (detail - 0.5) * 16);

        // Yamaçlarda zengin maden (ore), vadi tabanında verimli toprak
        if (ridge > 0.18 || (elev > 130 && resNoise > 0.45)) {
          ore[idx] = clampByte(95 + ridge * 130 + resNoise * 55);
        }
        if (distRiver < 14 && ridge === 0) {
          fertile[idx] = clampByte(120 + (1 - distRiver / 14) * 110);
        }
        if (resNoise > 0.66 && y > 96 && x > 40 && x < 86) {
          oil[idx] = clampByte((resNoise - 0.6) * 420);
        }
      }
    }
  }

  addSandShorelines(grid);
  finalizeRelief(grid, { x: 54, y: 60, r: 10 }, () => {
    // Kuzey-Güney vadi otoyolu
    paintRoadSegment(grid, curves, curveIdRef, 40, 0, 40, h - 1, 'highway', 1, true);
    // Hazır otoyol rampası + doğuya uzanan başlangıç bulvarı + dikey cadde (4-yönlü tam bağlı)
    paintRoadSegment(grid, curves, curveIdRef, 41, 60, 44, 60, 'highway_ramp', 0, true, { x: 40, y: 60 }, { x: 45, y: 60 });
    paintRoadSegment(grid, curves, curveIdRef, 45, 60, 59, 60, 'road_4l_tree', 0, true);
    paintRoadSegment(grid, curves, curveIdRef, 56, 48, 56, 72, 'road_2l', 0, true);
  }, curves);

  return {
    grid,
    externals: {
      highwayEntry: [
        { x: 40, y: 0, edge: 'north', label: 'Kuzey Vadi Otoyolu' },
        { x: 40, y: h - 1, edge: 'south', label: 'Güney Vadi Otoyolu' },
      ],
      railEntry: [
        { x: 36, y: 0, edge: 'north', label: 'Kuzey Vadi Demiryolu' },
        { x: 36, y: h - 1, edge: 'south', label: 'Güney Vadi Demiryolu' },
      ],
      seaLane: [
        { x: 80, y: h - 1, edge: 'south', label: 'Bozdağ Nehir Geçidi' },
      ],
      starterAnchor: { x: 56, y: 60 },
    },
    curves,
    nextCurveId: curveIdRef.id,
  };
}
