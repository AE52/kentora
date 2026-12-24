// Kentora — sözlük: taksi hizmeti (toplu taşıma çekmecesi satırı, araç takip kartı). Her girdi [Türkçe, İngilizce].
import { defineStrings } from '../define';

export const TAXI_STRINGS = defineStrings({
  'ui.taxi.section': ['Taksi Hizmeti', 'Taxi Service'],
  'ui.taxi.title': ['Taksi', 'Taxi'],
  'ui.taxi.none': [
    'Şehirde taksi yok. Taksi Durağı kurarsanız toplu taşımanın zayıf olduğu mahalleleri taksiler taşır.',
    'No taxis in the city. Build a Taxi Stand and taxis will serve areas where public transport is weak.',
  ],
  'ui.taxi.build': ['🚕 Taksi Durağı kur', '🚕 Build a Taxi Stand'],
  'ui.taxi.fleet': ['{depots} durak · {cars} araç', '{depots} {depots|stand|stands} · {cars} {cars|car|cars}'],
  'ui.taxi.load': ['{pct} dolu', '{pct} full'],
  'ui.taxi.carCut': ['Özel araç yolculukları {pct} azaldı', 'Private car trips cut by {pct}'],
  'ui.taxi.idle': [
    'Taksiler çalışmıyor: durağın elektriği, suyu ya da yol bağlantısı yok.',
    'Taxis are not running: the stand has no power, water or road link.',
  ],
  'ui.taxi.full': ['Taksiler tam dolu. Yeni durak daha çok yolcu taşır.', 'Taxis are full. Another stand would carry more riders.'],
  'ui.taxi.weak': [
    'Çevrede az yolcu var. Durak, toplu taşımanın uzağındaki kalabalık mahallelerde kazandırır.',
    'Few riders nearby. A stand earns more in busy areas away from public transport.',
  ],
  'ui.taxi.focus': ['Taksi durağına git', 'Go to the taxi stand'],
  'ctrl.follow.role.taxi.pickup': ['Taksi · yolcuya gidiyor', 'Taxi · going to a passenger'],
  'ctrl.follow.role.taxi.ride': ['Taksi · yolcu taşıyor', 'Taxi · carrying a passenger'],
  'ctrl.follow.role.taxi.back': ['Taksi · durağa dönüyor', 'Taxi · returning to the stand'],
});
