// Kentora — sözlük: yangın ve suç olayları (akış gönderileri, bildirimler, aylık özet). Her girdi [Türkçe, İngilizce].
import { defineStrings } from '../define';

export const EMERGENCY_STRINGS = defineStrings({
  'sim.em.crime.0': ['hırsızlık', 'burglary'],
  'sim.em.crime.1': ['vandallık', 'vandalism'],
  'sim.em.crime.2': ['soygun', 'robbery'],
  // Şehir akışı
  'sim.em.post.fire': ['Yangın çıktı: {bld}. İtfaiyeye haber verildi!', 'Fire at: {bld}. The fire service has been called!'],
  'sim.em.post.fireNoStation': [
    'Yangın çıktı: {bld}. Şehirde itfaiye yok, alevler söndürülemiyor! Yola bağlı bir İtfaiye İstasyonu kurun.',
    'Fire at: {bld}. The city has no fire station, so nobody can put it out! Build a Fire Station next to a road.',
  ],
  'sim.em.post.destroyed': ['{bld} yanarak yıkıldı. Ekipler yetişemedi.', '{bld} burned down. Crews could not get there in time.'],
  'sim.em.post.crime': ['{bld} çevresinde {crime} ihbarı var, polis çağrıldı.', 'A {crime} was reported at {bld}. Police have been called.'],
  'sim.em.post.crimeNoStation': [
    '{bld} çevresinde {crime} ihbarı var ama şehirde karakol yok! Yola bağlı bir Polis Karakolu kurun.',
    'A {crime} was reported at {bld}, but the city has no police station! Build one next to a road.',
  ],
  'sim.em.post.escaped': [
    '{bld} çevresindeki {crime} faili kaçtı. Mahalleli kendini güvende hissetmiyor, arazi değeri düştü.',
    'The {crime} suspect at {bld} got away. Neighbours feel unsafe and land value has dropped.',
  ],

  // Bina uyarıları
  'ui.alert.fire': ['🔥 Yangın', '🔥 On Fire'],
  'ui.alert.crime': ['🚨 Suç Olayı', '🚨 Crime in Progress'],
  'ui.tip.fire': [
    'Bina yanıyor. Ekip gelemiyorsa çalışan bir İtfaiye İstasyonu ve kesintisiz yol bağlantısı gerekir.',
    'This building is on fire. If no crew is coming, it needs a working Fire Station and an unbroken road link.',
  ],
  'ui.tip.crime': [
    'Burada suç işleniyor. Polis 18 gün içinde gelmezse fail kaçar ve çevrenin değeri düşer.',
    'A crime is under way here. If police do not arrive within 18 days, the suspect escapes and the area loses value.',
  ],
  'ui.em.damage': ['Yangın hasarı', 'Fire damage'],
  'ui.em.damageHint': ['Onarım sürüyor.', 'Repairs are under way.'],

  // Bildirim şeridi
  'ui.em.fireAt': ['Yangın: {bld}', 'Fire: {bld}'],
  'ui.em.crimeAt.0': ['Hırsızlık: {bld}', 'Burglary: {bld}'],
  'ui.em.crimeAt.1': ['Vandallık: {bld}', 'Vandalism: {bld}'],
  'ui.em.crimeAt.2': ['Soygun: {bld}', 'Robbery: {bld}'],
  'ui.em.fire.enroute': ['itfaiye yolda ({n} gün)', 'fire truck on its way ({n} {n|day|days})'],
  'ui.em.fire.working': ['itfaiye söndürüyor', 'crew is putting it out'],
  'ui.em.crime.enroute': ['polis yolda ({n} gün)', 'police on their way ({n} {n|day|days})'],
  'ui.em.crime.working': ['polis olay yerinde', 'police on the scene'],
  'ui.em.fire.no_station': ['itfaiye yok! İstasyon kurun', 'no fire station! Build one'],
  'ui.em.crime.no_station': ['karakol yok! Polis Karakolu kurun', 'no police station! Build one'],
  'ui.em.fire.no_power': ['istasyonun elektriği ya da suyu yok', 'fire station has no power or water'],
  'ui.em.crime.no_power': ['karakolun elektriği ya da suyu yok', 'police station has no power or water'],
  'ui.em.fire.busy': ['tüm itfaiye ekipleri görevde', 'all fire crews are busy'],
  'ui.em.crime.busy': ['tüm polis ekipleri görevde', 'all police cars are busy'],
  'ui.em.fire.no_road': ['istasyondan yol bağlantısı yok', 'no road link from the station'],
  'ui.em.crime.no_road': ['karakoldan yol bağlantısı yok', 'no road link from the station'],
  'ui.em.done.extinguished': ['yangın söndürüldü', 'fire put out'],
  'ui.em.done.destroyed': ['bina yandı, yıkıldı', 'building burned down'],
  'ui.em.done.solved': ['polis olayı çözdü', 'police solved the case'],
  'ui.em.done.escaped': ['fail kaçtı', 'suspect got away'],
  'ui.em.more': ['+{n} olay daha', '+{n} more {n|incident|incidents}'],
  'ui.em.focusTitle': ['Olay yerine git', 'Go to the scene'],
  'ui.em.damagePct': ['hasar {pct}', 'damage {pct}'],

  // İstatistik çekmecesi
  'ui.em.stats.title': ['Yangın & Suç', 'Fires & Crime'],
  'ui.em.stats.thisMonth': ['Bu ay', 'This month'],
  'ui.em.stats.lastMonth': ['Geçen ay', 'Last month'],
  'ui.em.stats.year': ['12 ay', '12 months'],
  'ui.em.stats.fires': ['Çıkan yangın', 'Fires started'],
  'ui.em.stats.extinguished': ['Söndürülen', 'Put out'],
  'ui.em.stats.destroyed': ['Yıkılan bina', 'Buildings lost'],
  'ui.em.stats.crimes': ['Suç olayı', 'Crimes'],
  'ui.em.stats.solved': ['Çözülen', 'Solved'],
  'ui.em.stats.escaped': ['Çözülemeyen', 'Unsolved'],
  'ui.em.stats.chart': ['Aylık olaylar (son 12 ay)', 'Incidents per month (last 12 months)'],
  'ui.em.stats.chartFires': ['Yangın', 'Fires'],
  'ui.em.stats.chartCrimes': ['Suç', 'Crimes'],
  'ui.em.stats.units': ['Hazır ekip: {fire} itfaiye · {police} polis', 'Crews ready: {fire} fire · {police} police'],
  'ui.em.stats.grace': [
    'Yeni şehirde ilk {n} ay olay çıkmaz. Bu sürede itfaiye ve karakol kurun.',
    'New cities get {n} {n|month|months} without incidents. Use the time to build fire and police stations.',
  ],
});
