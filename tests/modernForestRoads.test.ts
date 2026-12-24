import { describe, expect, it } from 'vitest';
import { ModernGame } from '../src/modern/sim/modernGame';
import { isTunnelPortalCell, roadHidesTrees, timberSupply } from '../src/modern/sim/forestClear';
import { roadElevLevel, roadElevLiftPx, roadElevCodeOnLayer } from '../src/modern/sim/roadElevation';
import { ROAD_TYPE_TO_CODE, TERRAIN_FOREST, TERRAIN_GRASS } from '../src/modern/sim/types';
import {
  RailMaskCache,
  TREE_CROWNS,
  forestLayerHash,
  planForestTrees,
  type ForestPlacementEnv,
  type PlacedTree,
} from '../src/modern/render/forestPlacement';

const X0 = 40;
const Y0 = 40;
const N = 24;

/** Düz, tamamen ormanlık N×N alan. */
function forestGame(): ModernGame {
  const game = ModernGame.create('marmar_koyu', 911, { startMoney: 5_000_000, unlockAll: true, unlockAllTiles: true });
  const g = game.state.grid;
  for (let y = Y0 - 8; y < Y0 + N + 8; y++) {
    for (let x = X0 - 8; x < X0 + N + 8; x++) {
      const i = y * g.w + x;
      g.terrain[i] = TERRAIN_FOREST;
      g.height[i] = 100;
      g.road[i] = 0;
      g.roadElev[i] = 0;
      g.roadX[i] = 0;
      g.roadXMeta[i] = 0;
      g.zone[i] = 0;
      g.occ[i] = -1;
    }
  }
  return game;
}

const line = (x0: number, y0: number, x1: number, y1: number): Array<{ x: number; y: number }> => {
  const out: Array<{ x: number; y: number }> = [];
  const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
  for (let i = 0; i <= n; i++) out.push({ x: x0 + Math.sign(x1 - x0) * i, y: y0 + Math.sign(y1 - y0) * i });
  return out;
};

function env(game: ModernGame): ForestPlacementEnv {
  const g = game.state.grid;
  return {
    zAt: () => 0,
    roadHalf: () => 0.3,
    surfaceZ: (idx, layer) => roadElevLiftPx(roadElevCodeOnLayer(g, idx, layer)),
    rail: new RailMaskCache().get(game.state),
  };
}

/** Ağacın tacı (elips) zemin yolunun orta şeridine biniyor mu — bağımsız, sık örneklemeli denetim. */
function coversGroundRoad(game: ModernGame, t: PlacedTree): boolean {
  const g = game.state.grid;
  const c = TREE_CROWNS[t.frame];
  for (let a = -10; a <= 10; a++) {
    for (let b = -10; b <= 10; b++) {
      if (a * a + b * b > 100) continue;
      const px = t.wx + (a / 10) * c.rx * t.scale;
      const py = t.wy + 3 - c.cy * t.scale + (b / 10) * c.ry * t.scale;
      const gx = (px / 32 + py / 16) / 2;
      const gy = (py / 16 - px / 32) / 2;
      const cx = Math.floor(gx);
      const cy = Math.floor(gy);
      const i = cy * g.w + cx;
      if (g.road[i] === 0 || g.roadElev[i] !== 0) continue;
      const alongX = g.road[i - 1] > 0 && g.road[i + 1] > 0;
      // Yolun açıkta biten ucu karo ortasında kapanır; boş yarısı yol sayılmaz
      if (!alongX && !(g.road[i - g.w] > 0 && g.road[i + g.w] > 0)) continue;
      const off = alongX ? Math.abs(gy - cy - 0.5) : Math.abs(gx - cx - 0.5);
      if (off < 0.28) return true;
    }
  }
  return false;
}

const treesIn = (list: PlacedTree[], x: number, y: number): PlacedTree[] =>
  list.filter((t) => Math.floor(t.gx) === x && Math.floor(t.gy) === y);

describe('Ormandan geçen yol, ray ve yapılar', () => {
  it('yüzey yolu ağaçları keser; geri alınca orman aynen döner', () => {
    const game = forestGame();
    const g = game.state.grid;
    const before = g.terrain.slice();
    const cells = line(X0 + 2, Y0 + 10, X0 + 20, Y0 + 10);
    expect(game.placeRoadCells(cells, 'road_2l', undefined, { level: 0, auto: true }).ok).toBe(true);
    for (const c of cells) expect(g.terrain[c.y * g.w + c.x]).toBe(TERRAIN_GRASS);
    expect(g.terrain[(Y0 + 11) * g.w + X0 + 10]).toBe(TERRAIN_FOREST);
    expect(game.undoLastAction().ok).toBe(true);
    expect(Array.from(g.terrain)).toEqual(Array.from(before));
  });

  it('tünelin üstündeki orman kalır, tünel ağzı açılır', () => {
    const game = forestGame();
    const g = game.state.grid;
    expect(game.placeRoadCells(line(X0, Y0 + 10, X0 + 3, Y0 + 10), 'road_2l').ok).toBe(true);
    const cells = line(X0 + 3, Y0 + 10, X0 + 14, Y0 + 10);
    expect(game.placeRoadCells(cells, 'road_2l', undefined, { level: -1, auto: true }).ok).toBe(true);
    let inside = 0;
    let portals = 0;
    for (const c of cells) {
      const i = c.y * g.w + c.x;
      if (roadElevLevel(g.roadElev[i]) >= 0) continue;
      if (isTunnelPortalCell(g, i)) {
        portals++;
        expect(g.terrain[i]).toBe(TERRAIN_GRASS);
      } else {
        inside++;
        expect(g.terrain[i]).toBe(TERRAIN_FOREST);
        expect(roadHidesTrees(g, i)).toBe(false);
      }
    }
    expect(portals).toBeGreaterThan(0);
    expect(inside).toBeGreaterThan(4);
    const trees = planForestTrees(g, X0, Y0, X0 + N, Y0 + N, env(game));
    expect(treesIn(trees, X0 + 10, Y0 + 10).length).toBeGreaterThan(0);
  });

  it('kamu binası ve tren hattı tabanındaki ağaçlar kesilir', () => {
    const game = forestGame();
    const g = game.state.grid;
    expect(game.placeRoadCells(line(X0, Y0 + 6, X0 + 22, Y0 + 6), 'road_2l').ok).toBe(true);
    const a = game.placeBuilding('train_station', X0 + 1, Y0 + 7);
    const b = game.placeBuilding('train_station', X0 + 17, Y0 + 7);
    expect(a.ok && b.ok).toBe(true);
    for (const bld of game.state.buildings) {
      for (let y = bld.y; y < bld.y + bld.h; y++) {
        for (let x = bld.x; x < bld.x + bld.w; x++) expect(g.terrain[y * g.w + x]).not.toBe(TERRAIN_FOREST);
      }
    }
    const r = game.createTransitLine('train', [
      { x: X0 + 1, y: Y0 + 7 },
      { x: X0 + 17, y: Y0 + 7 },
    ]);
    expect(r.ok, r.reason).toBe(true);
    const path = game.state.transitLines[0].path!;
    expect(path.length).toBeGreaterThan(5);
    const trees = planForestTrees(g, X0, Y0, X0 + N, Y0 + N, env(game));
    expect(trees.length).toBeGreaterThan(100);
    for (const p of path) {
      expect(g.terrain[p.y * g.w + p.x]).not.toBe(TERRAIN_FOREST);
      expect(treesIn(trees, p.x, p.y)).toHaveLength(0);
    }
  });

  it('eski kayıt: yol altında orman kodu kalsa da ağaç yolun üstüne çizilmez, komşu taç yolu kapatmaz', () => {
    const game = forestGame();
    const g = game.state.grid;
    // Eski sürüm araziyi değiştirmiyordu: yol kodu doğrudan orman karosuna yazılı
    const code = ROAD_TYPE_TO_CODE.road_2l;
    for (let k = 0; k < N; k++) {
      g.road[(Y0 + 12) * g.w + X0 + k] = code;
      g.road[(Y0 + k) * g.w + X0 + 12] = code;
    }
    const loaded = ModernGame.fromJSON(game.serialize());
    const lg = loaded.state.grid;
    expect(lg.terrain[(Y0 + 12) * lg.w + X0 + 5]).toBe(TERRAIN_FOREST);
    const trees = planForestTrees(lg, X0, Y0, X0 + N, Y0 + N, env(loaded));
    expect(trees.length).toBeGreaterThan(600);
    for (const t of trees) {
      expect(lg.road[Math.floor(t.gy) * lg.w + Math.floor(t.gx)]).toBe(0);
      expect(coversGroundRoad(loaded, t)).toBe(false);
    }
    // Yol kenarı bomboş kalmaz: hemen öndeki sırada da ağaç var
    let front = 0;
    for (let k = 0; k < N; k++) front += treesIn(trees, X0 + k, Y0 + 13).length;
    expect(front).toBeGreaterThan(10);
  });

  it('yüksek tabliyenin altında ağaç yoktur; arkasındaki ağaçlar tabliyenin altında çizilir', () => {
    const game = forestGame();
    const g = game.state.grid;
    const cells = line(X0, Y0 + 12, X0 + N - 1, Y0 + 12);
    const r = game.placeRoadCells(cells, 'road_2l', undefined, { level: 3, auto: true });
    expect(r.ok, r.reason).toBe(true);
    const trees = planForestTrees(g, X0, Y0, X0 + N, Y0 + N, env(game));
    for (const c of cells) expect(treesIn(trees, c.x, c.y)).toHaveLength(0);
    const behind = trees.filter((t) => t.behindDeck);
    expect(behind.length).toBeGreaterThan(5);
    for (const t of behind) expect(t.gy).toBeLessThan(Y0 + 12.5);
  });

  it('yerleşim deterministiktir; imza komşu yol değişince değişir', () => {
    const game = forestGame();
    const g = game.state.grid;
    const e = env(game);
    expect(planForestTrees(g, X0, Y0, X0 + 16, Y0 + 16, e)).toEqual(planForestTrees(g, X0, Y0, X0 + 16, Y0 + 16, e));
    const h0 = forestLayerHash(g, null, X0, Y0, X0 + 16, Y0 + 16);
    g.road[(Y0 + 5) * g.w + X0 + 18] = 1;
    expect(forestLayerHash(g, null, X0, Y0, X0 + 16, Y0 + 16)).not.toBe(h0);
  });

  it('ormancılık primi çevredeki ayakta ormana bakar; taban kesilse de sürer, orman bitince kaybolur', () => {
    const game = forestGame();
    const g = game.state.grid;
    const b = { x: X0 + 8, y: Y0 + 8, w: 2, h: 2 };
    expect(timberSupply(g, b)).toBe(1);
    for (let y = b.y; y < b.y + 2; y++) for (let x = b.x; x < b.x + 2; x++) g.terrain[y * g.w + x] = TERRAIN_GRASS;
    expect(timberSupply(g, b)).toBe(1);
    for (let y = Y0; y < Y0 + 20; y++) for (let x = X0; x < X0 + 20; x++) g.terrain[y * g.w + x] = TERRAIN_GRASS;
    expect(timberSupply(g, b)).toBe(0);
  });
});
