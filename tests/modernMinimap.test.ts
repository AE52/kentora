import { describe, expect, it } from 'vitest';
import { minimapSignature, paintMinimap } from '../src/modern/render/minimap';
import { ModernGame } from '../src/modern/sim/modernGame';
import { TERRAIN_WATER } from '../src/modern/sim/types';

const none = () => null;

function paint(game: ModernGame, overlay: Parameters<typeof paintMinimap>[1] = 'none', sample: Parameters<typeof paintMinimap>[2] = none) {
  const g = game.state.grid;
  const out = new Uint8ClampedArray(g.w * g.h * 4);
  paintMinimap(game.state, overlay, sample, out);
  return (x: number, y: number) => Array.from(out.subarray((y * g.w + x) * 4, (y * g.w + x) * 4 + 3));
}

describe('mini harita', () => {
  const make = () => ModernGame.create('marmar_koyu', 7, { startMoney: 200_000 });
  const roadCells = (ax: number, y: number) => Array.from({ length: 12 }, (_, i) => ({ x: ax + i, y }));

  it('özet yalnız şehrin görünen kısmı değişince değişir', () => {
    const game = make();
    const { x: ax, y: ay } = game.state.externals.starterAnchor;
    const s0 = minimapSignature(game.state, 'none');
    game.state.money += 5_000;
    game.stepDay();
    expect(minimapSignature(game.state, 'none')).toBe(s0);
    expect(game.placeRoadCells(roadCells(ax, ay + 6), 'road_2l').ok).toBe(true);
    const s1 = minimapSignature(game.state, 'none');
    expect(s1).not.toBe(s0);
    game.paintZoneCells([{ x: ax + 2, y: ay + 7 }], 'res_low');
    expect(minimapSignature(game.state, 'none')).not.toBe(s1);
    expect(minimapSignature(game.state, 'power')).not.toBe(minimapSignature(game.state, 'none'));
  });

  it('yol, su ve imar ayrı renklerle boyanır', () => {
    const game = make();
    const { x: ax, y: ay } = game.state.externals.starterAnchor;
    game.placeRoadCells(roadCells(ax, ay + 6), 'road_2l');
    const before = paint(game)(ax + 2, ay + 7);
    game.paintZoneCells([{ x: ax + 2, y: ay + 7 }], 'res_low');
    const at = paint(game);
    const [r, g, b] = at(ax + 2, ay + 6);
    expect(Math.min(r, g, b)).toBeGreaterThan(200);
    expect(at(ax + 2, ay + 7)).not.toEqual(before);
    const { grid } = game.state;
    const water = grid.terrain.findIndex((t) => t === TERRAIN_WATER);
    const [wr, , wb] = at(water % grid.w, Math.floor(water / grid.w));
    expect(wb).toBeGreaterThan(wr);
  });

  it('bilgi katmanı açıkken katman rengiyle boyanır', () => {
    const game = make();
    const { x: ax, y: ay } = game.state.externals.starterAnchor;
    const idx = (ay + 10) * game.state.grid.w + ax;
    const at = paint(game, 'pollution', (i) => (i === idx ? { color: 0xff0000, alpha: 0.9 } : null));
    expect(at(ax, ay + 10)).toEqual([255, 0, 0]);
    const [r, g, b] = at(ax + 1, ay + 10);
    expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThan(40);
  });
});
