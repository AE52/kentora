// Kentora — sözlük: su kirliliği (musluk suyu kalitesi, yerleştirme önizlemesi, uyarılar). Her girdi [Türkçe, İngilizce].
import { defineStrings } from '../define';

export const WATER_STRINGS = defineStrings({
  // Şehir akışı
  'sim.wq.post.dirty': [
    'Musluktan kirli su akıyor ({pct}% kirlilik)! Pompa atık suyu geri çekiyor. Pompayı deşarjdan en az 12 karo uzağa taşıyın (nehirde akıntının yukarısına) ya da deşarj yerine arıtma tesisi kurun.',
    'Dirty water is coming out of the taps ({pct}% polluted)! The pump is drawing sewage back in. Move the pump at least 12 tiles from the outfall (upstream on a river), or replace the outfall with a treatment plant.',
  ],
  'sim.wq.post.clean': [
    'Musluk suyu yeniden temiz. Rahat bir nefes aldık!',
    'The tap water is clean again. What a relief!',
  ],

  // Kalite sözcükleri
  'ui.wq.level.0': ['Temiz', 'Clean'],
  'ui.wq.level.1': ['Hafif kirli', 'Slightly polluted'],
  'ui.wq.level.2': ['Kirli', 'Dirty'],
  'ui.wq.level.3': ['İçilmez', 'Undrinkable'],

  // Yerleştirme önizlemesi
  'ctrl.prev.wq.pump.0': [' · Su kalitesi: Temiz', ' · Water quality: Clean'],
  'ctrl.prev.wq.pump.1': [' · Su kalitesi: Hafif kirli (zararsız)', ' · Water quality: Slightly polluted (harmless)'],
  'ctrl.prev.wq.pump.2': [' · Su kalitesi: KİRLİ, deşarjdan uzaklaşın', ' · Water quality: DIRTY, move away from the outfall'],
  'ctrl.prev.wq.pump.3': [' · Su kalitesi: İÇİLMEZ, deşarjdan uzaklaşın', ' · Water quality: UNDRINKABLE, move away from the outfall'],
  'ctrl.prev.wq.out.safe': [' · Pompaların suyu temiz kalır', ' · Your pumps stay clean'],
  'ctrl.prev.wq.out.slight': [' · Pompa suyu hafif kirlenir (zararsız)', ' · Pump water gets slightly polluted (harmless)'],
  'ctrl.prev.wq.out.dirty': [
    ' · {n} pompanın suyunu KİRLETİR, uzaklaşın',
    ' · Would make water DIRTY at {n} {n|pump|pumps}, move away',
  ],
  'ctrl.prev.wq.out.none': [' · Pompayı buradan uzağa kurun', ' · Build your pump far from here'],

  // Bina uyarısı, gözden geçiren
  'ui.alert.dirty_water': ['🤢 Kirli Su', '🤢 Dirty Water'],
  'ui.tip.dirtyWater': [
    'Musluktan kirli su akıyor: sakinler hastalanıyor. Pompayı deşarjdan en az 12 karo uzağa taşıyın ya da deşarj yerine arıtma tesisi kurun.',
    'The tap water is dirty and residents are getting sick. Move the pump at least 12 tiles from the outfall, or replace the outfall with a treatment plant.',
  ],
  'ui.tip.dirtyPump': [
    'Bu pompa atık suyu geri çekiyor. En az 12 karo uzağa taşıyın ya da deşarj yerine arıtma tesisi kurun.',
    'This pump is drawing sewage. Move it at least 12 tiles away, or replace the outfall with a treatment plant.',
  ],
  'ui.wq.inspTap': ['Musluk suyu', 'Tap water'],
  'ui.wq.inspIntake': ['Çekilen su', 'Water intake'],
  'ui.wq.inspValue': ['{level} ({pct} kirlilik)', '{level} ({pct} polluted)'],

  // Üst şerit
  'ui.wq.chip': ['Kirli su: {n} bina, {sick} hasta', 'Dirty water: {n} {n|building|buildings}, {sick} sick'],
  'ui.wq.chipFix': [
    'Pompayı deşarjdan uzağa taşıyın ya da arıtma tesisi kurun',
    'Move the pump away from the outfall or build a treatment plant',
  ],
  'ui.wq.chipTitle': ['Kirli su çeken pompaya git', 'Go to the pump drawing dirty water'],

  // Bilgi katmanı
  'ui.overlay.water_pollution': ['Su Kirliliği', 'Water Pollution'],
  'ui.overlay.water_pollution.low': ['Temiz', 'Clean'],
  'ui.overlay.water_pollution.high': ['Kirli', 'Dirty'],
  'ui.wq.legend.supply': ['Şebeke suyu: {level}', 'Tap water: {level}'],
  'ui.wq.legend.river': ['Nehir kirliliği kuzeyden güneye taşır.', 'The river carries pollution from north to south.'],
  'ui.wq.legend.sea': ['Kirlilik denizde her yöne yayılır.', 'In the sea, pollution spreads in every direction.'],
});
