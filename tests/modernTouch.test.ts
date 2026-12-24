// Kentora — dokunmatik durum makinesi: gezinme, çizim, iki parmağa geçişte iptal, uzun basış.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TouchInput, type TouchToolMode } from '../src/modern/input/touchInput';

let mode: TouchToolMode;
let log: string[];
let longResult: boolean;
let input: TouchInput;

beforeEach(() => {
  vi.useFakeTimers();
  mode = 'pan';
  log = [];
  longResult = false;
  const at = (n: string) => (p: { x: number; y: number }) => void log.push(`${n} ${p.x},${p.y}`);
  input = new TouchInput({
    mode: () => mode,
    tap: at('tap'),
    drawStart: at('start'),
    drawMove: at('move'),
    drawEnd: at('end'),
    drawCancel: () => void log.push('cancel'),
    aimMove: at('aim'),
    aimEnd: at('aimEnd'),
    longPress: () => (log.push('long'), longResult),
    panBy: (dx, dy) => void log.push(`pan ${dx},${dy}`),
    pinch: (a, b, s) => void log.push(`pinch ${a.x},${a.y}>${b.x},${b.y} x${s.toFixed(2)}`),
    fling: () => void log.push('fling'),
  });
});
afterEach(() => vi.useRealTimers());

describe('dokunmatik girdi', () => {
  it('kısa dokunuş seçer, küçük titreme kaydırma sayılmaz', () => {
    input.down(1, 100, 100);
    input.move(1, 104, 103, 10);
    input.up(1, 104, 103, 20);
    expect(log).toEqual(['tap 104,103']);
  });
  it('inceleme modunda tek parmak kaydırır, seçmez', () => {
    input.down(1, 100, 100);
    input.move(1, 120, 100, 10);
    input.move(1, 130, 105, 26);
    input.up(1, 130, 105, 200);
    expect(log).toEqual(['pan 20,0', 'pan 10,5']);
  });
  it('araç etkinken çizim ilk dokunulan yerden başlar', () => {
    mode = 'drag';
    input.down(1, 100, 100);
    input.move(1, 140, 100, 10);
    input.up(1, 150, 100, 20);
    expect(log).toEqual(['start 100,100', 'move 140,100', 'end 150,100']);
  });
  it('çizim iki parmağa dönüşürse uygulanmaz', () => {
    mode = 'drag';
    input.down(1, 100, 100);
    input.move(1, 140, 100, 10);
    input.down(2, 240, 100);
    input.move(2, 340, 100, 20);
    input.up(2, 340, 100, 30);
    input.move(1, 180, 180, 40);
    input.up(1, 180, 180, 50);
    expect(log).toEqual(['start 100,100', 'move 140,100', 'cancel', 'pinch 190,100>240,100 x2.00']);
  });
  it('iki parmak birlikte inerse hiçbir şey çizilmez ya da seçilmez', () => {
    mode = 'drag';
    input.down(1, 100, 100);
    input.down(2, 200, 100);
    vi.advanceTimersByTime(1000);
    input.up(1, 100, 100, 5);
    input.up(2, 200, 100, 6);
    expect(log).toEqual([]);
  });
  it('hareketsiz basılı tutmak fırçayı başlatır; pointercancel geri alır', () => {
    mode = 'drag';
    input.down(1, 50, 50);
    vi.advanceTimersByTime(300);
    input.cancel(1);
    input.up(1, 50, 50, 400);
    expect(log).toEqual(['start 50,50', 'cancel']);
    expect(input.active).toBe(false);
  });
  it('işlenen uzun basış dokunma sayılmaz, işlenmeyen sayılır', () => {
    mode = 'aim';
    longResult = true;
    input.down(1, 10, 10);
    vi.advanceTimersByTime(700);
    input.up(1, 10, 10, 700);
    expect(log).toEqual(['long']);
    longResult = false;
    input.down(1, 10, 10);
    vi.advanceTimersByTime(700);
    input.up(1, 10, 10, 1500);
    expect(log).toEqual(['long', 'long', 'tap 10,10']);
  });
});
