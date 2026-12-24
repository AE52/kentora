// Kentora — sözlük: grafik kalitesi ayarı ve kare hızı göstergesi. Her girdi [Türkçe, İngilizce].
import { defineStrings } from '../define';

export const GRAPHICS_STRINGS = defineStrings({
  'gfx.title': ['Grafik kalitesi', 'Graphics quality'],
  'gfx.auto': ['Otomatik', 'Auto'],
  'gfx.low': ['Düşük', 'Low'],
  'gfx.medium': ['Orta', 'Medium'],
  'gfx.high': ['Yüksek', 'High'],
  'gfx.autoNow': ['Şu an: {level}', 'Now: {level}'],
  'gfx.fps': ['Kare hızını göster', 'Show frame rate'],
  'gfx.fpsValue': ['{fps} kare/sn', '{fps} FPS'],
});
