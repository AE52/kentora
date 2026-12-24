// Kentora — sözlük: dokunmatik araç çubuğu ve küçük ekran düzeni. Her girdi [Türkçe, İngilizce].
import { defineStrings } from '../define';

export const TOUCH_STRINGS = defineStrings({
  'touch.bar': ['Araç işlemleri', 'Tool actions'],
  'touch.build': ['İnşa Et', 'Build'],
  'touch.place': ['Yerleştir', 'Place'],
  'touch.demolish': ['Yık', 'Demolish'],
  'touch.buy': ['Satın Al', 'Buy'],
  'touch.cancel': ['Vazgeç', 'Cancel'],
  'touch.levelUp': ['Yolu bir kademe yükselt', 'Raise road one level'],
  'touch.levelDown': ['Yolu bir kademe alçalt', 'Lower road one level'],
  'touch.exit': ['Aracı Bırak', 'Put Tool Away'],
  'touch.more': ['Diğer denetimler', 'More controls'],
  'touch.hint.road': ['Tek parmakla çiz, iki parmakla gezin', 'Draw with one finger, move the map with two'],
  'touch.hint.place': ['Yer seçmek için dokun', 'Tap to choose a spot'],
  'touch.hint.curve': ['Eğri için üç noktaya dokun', 'Tap three points for a curve'],
  'touch.hint.zone': ['Boyamak için sürükle', 'Drag to paint'],
});
