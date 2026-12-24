// Kentora — sözlük: adım adım öğretici. Her girdi [Türkçe, İngilizce].
// `{…}` içindeki adlar düğmelerin kendi metninden gelir; oyuncu ekranda aynı sözcüğü arar.
import { defineStrings } from '../define';

export const TUTORIAL_STRINGS = defineStrings({
  'tut.offer.title': ['İlk şehrini birlikte kuralım mı?', 'Shall we build your first city together?'],
  'tut.offer.text': [
    'On kısa adım: yoldan ilk otobüs hattına. İstediğin an bırakabilirsin.',
    'Ten short steps, from the first road to the first bus line. You can stop at any time.',
  ],
  'tut.offer.start': ['Başla', 'Start'],
  'tut.offer.skip': ['Kendim kurarım', "I'll build on my own"],
  'tut.restart': ['🎓 Öğreticiyi başlat', '🎓 Start the tutorial'],
  'tut.stepOf': ['Adım {n}/{total}', 'Step {n} of {total}'],
  'tut.show': ['Göster', 'Show me'],
  'tut.quit': ['Öğreticiyi kapat', 'Close the tutorial'],
  'tut.poor': [
    'Bunun için yaklaşık ₵{cost} gerekiyor, kasada ₵{money} var. Ay sonu gelirini bekle ya da Bütçe’den kredi al.',
    'This needs about ₵{cost} and you have ₵{money}. Wait for month-end income or take a loan in the Budget.',
  ],
  'tut.poorLoan': [
    'Bunun için yaklaşık ₵{cost} gerekiyor, kasada ₵{money} var. Kimse yaşamadığı için gelir de yok: Bütçe’den kredi al.',
    'This needs about ₵{cost} and you have ₵{money}. With no residents there is no income yet, so take a loan in the Budget.',
  ],

  'tut.morePower.title': ['Elektriği artır', 'Add more power'],
  'tut.morePower.text': [
    'Evler dolunca elektrik yetmeyecek. Sokağın yanına bir “{turbine}” daha kur.',
    'Once the homes fill up, power will run short. Place another “{turbine}” beside a street.',
  ],
  'tut.morePower.why': [
    'İhtiyaç üretime yaklaşınca yeni santral kur. Açık başlarsa mahalleler sırayla karanlıkta kalır.',
    'Build a new plant when demand gets close to supply. In a shortage, neighbourhoods go dark in turns.',
  ],

  'tut.road.title': ['Yol çiz', 'Draw a road'],
  'tut.road.text': [
    '“{roads}” bölümünü aç. Mevcut yoldan başlayıp sürükleyerek yeni bir sokak çiz.',
    'Open “{roads}”. Start on the existing road and drag to draw a new street.',
  ],
  'tut.road.why': [
    'Evler yalnız yol kenarına kurulur. Elektrik de yollar boyunca ilerler.',
    'Homes only go up beside a road, and power travels along roads too.',
  ],

  'tut.zone.title': ['Konut alanı ayır', 'Zone some homes'],
  'tut.zone.text': [
    '“{zones}” bölümünde “{res}” seç ve sokağın iki yanını boya.',
    'In “{zones}”, pick “{res}” and paint both sides of your street.',
  ],
  'tut.zone.why': [
    'İmar ücretsizdir. Sen yeri ayırırsın, evleri halk kurar.',
    'Zoning is free. You set the land aside and people build the homes.',
  ],

  'tut.power.title': ['Elektrik getir', 'Bring electricity'],
  'tut.power.text': [
    '“{power}” bölümünden “{turbine}” seç ve sokağın hemen yanına kur.',
    'In “{power}”, pick “{turbine}” and place it right next to your street.',
  ],
  'tut.power.connect': [
    'Elektrik konut alanına ulaşmıyor. “{pylon}” seç, santralden sokağa sürükle.',
    'Power isn’t reaching the homes. Pick “{pylon}” and drag from the plant to your street.',
  ],
  'tut.power.why': [
    'Yola değen elektrik bütün sokağa yayılır. Elektriksiz yere kimse bina yapmaz.',
    'Once power touches a road it spreads along the street. Nobody builds without it.',
  ],

  'tut.water.title': ['Su getir', 'Bring water'],
  'tut.water.text': [
    '“{water}” bölümünden “{tower}” seç ve sokağın yanındaki boş bir karoya kur.',
    'In “{water}”, pick “{tower}” and place it on a free tile beside your street.',
  ],
  'tut.water.power': [
    'Su kaynağının elektriği yok. “{pylon}” seç, sokaktan su kaynağına sürükle.',
    'Your water source has no power. Pick “{pylon}” and drag from the street to it.',
  ],
  'tut.water.pipe': [
    '“{pipe}” seç, su kaynağından başlayıp sokak boyunca sürükle.',
    'Pick “{pipe}” and drag from the water source along your street.',
  ],
  'tut.water.why': [
    'Boru, çevresindeki 4 karoya su verir. Yolun altından geçebilir.',
    'A pipe serves everything within 4 tiles and can run under roads.',
  ],

  'tut.sewage.title': ['Atık suyu topla', 'Take away the sewage'],
  'tut.sewage.text': [
    '“{water}” bölümünden “{plant}” seç ve boru hattının yanına kur.',
    'In “{water}”, pick “{plant}” and place it beside your pipe.',
  ],
  'tut.sewage.power': [
    'Arıtma tesisinin elektriği yok. “{pylon}” seç, sokaktan tesise sürükle.',
    'The treatment plant has no power. Pick “{pylon}” and drag from the street to it.',
  ],
  'tut.sewage.pipe': [
    '“{pipe}” seç, arıtma tesisini konut alanındaki boruya bağla.',
    'Pick “{pipe}” and join the treatment plant to the pipe by the homes.',
  ],
  'tut.sewage.why': [
    'Aynı boru atık suyu da taşır. Kanalizasyonsuz evler gelişemez.',
    'The same pipe carries sewage. Homes without it can’t level up.',
  ],

  'tut.residents.title': ['İlk sakinleri karşıla', 'Welcome the first residents'],
  'tut.residents.text': [
    'Evler birkaç günde biter ve insanlar taşınır. Beklerken 2× ya da 3× hıza geçebilirsin.',
    'Homes finish in a few days and people move in. Switch to 2× or 3× speed while you wait.',
  ],
  'tut.residents.paused': [
    'Zaman durmuş. Üstteki hız düğmelerinden birine bas.',
    'Time is paused. Press one of the speed buttons at the top.',
  ],
  'tut.residents.why': [
    'Yolu, elektriği ve suyu olan konut alanında inşaat kendiliğinden başlar.',
    'Construction starts by itself on zoned land with a road, power and water.',
  ],

  'tut.budget.title': ['Bütçeye bak', 'Look at the budget'],
  'tut.budget.text': [
    'Üstteki ₵ göstergesine ya da alttaki ₵ düğmesine bas.',
    'Press the ₵ figure at the top or the ₵ button at the bottom.',
  ],
  'tut.budget.why': [
    'Vergi gelirini ve aylık gideri burada görürsün. %9’un üstündeki vergi yeni gelenleri azaltır.',
    'It shows your tax income and monthly costs. Tax above 9% puts newcomers off.',
  ],

  'tut.service.title': ['İlk hizmeti kur', 'Build your first service'],
  'tut.service.text': [
    '“{services}” bölümünden “{clinic}” seç ve evlere yakın, yolun yanına kur.',
    'In “{services}”, pick “{clinic}” and place it by the road, close to the homes.',
  ],
  'tut.service.connect': [
    'Bina çalışmıyor: su, kanalizasyon ya da elektrik ulaşmıyor. “{pipe}” ile boruyu yanına uzat.',
    'The building isn’t working: it lacks water, sewage or power. Extend the pipe to it with “{pipe}”.',
  ],
  'tut.service.why': [
    'Hizmetler çevredeki evleri mutlu eder. Her ay bakım parası da ister.',
    'Services make nearby homes happier, but they cost upkeep every month.',
  ],

  'tut.grow.title': ['Kasabayı {need} nüfusa ulaştır', 'Grow to {need} residents'],
  'tut.grow.text': [
    'Yer dolduysa yeni sokak çiz, konut alanı ayır ve boruyu uzat. Biraz ticaret ve sanayi iş sağlar.',
    'If the land is full, add a street, zone more homes and extend the pipe. Shops and industry bring jobs.',
  ],
  'tut.grow.power': [
    'Elektrik yetmiyor. Sokağın yanına bir “{turbine}” daha kur.',
    'You’re short of power. Place another “{turbine}” beside a street.',
  ],
  'tut.grow.water': [
    'Su yetmiyor. Borunun yanına bir “{tower}” daha kur.',
    'You’re short of water. Place another “{tower}” beside the pipe.',
  ],
  'tut.grow.sewage': [
    'Kanalizasyon yetmiyor. Borunun yanına bir “{plant}” daha kur.',
    'Sewage capacity is short. Place another “{plant}” beside the pipe.',
  ],
  'tut.grow.why': [
    '{need} nüfusta ilk kilometre taşı ₵{grant} hibe getirir. Otobüs de ancak yolcu olunca işe yarar.',
    'The first milestone at {need} residents pays a ₵{grant} grant. A bus also needs people to ride it.',
  ],

  'tut.bus.title': ['İlk otobüs hattını aç', 'Open your first bus line'],
  'tut.bus.text': [
    '“{transit}” bölümünü aç ve “{busLine}” seç. Depo kurman gerekmez.',
    'Open “{transit}” and pick “{busLine}”. You don’t need a depot.',
  ],
  'tut.bus.stops': [
    'Yolun üstünde birbirinden uzak iki noktaya tıkla: evlerin arası iyi bir başlangıç.',
    'Click two spots on the road, well apart. Among the homes is a good place to start.',
  ],
  'tut.bus.finish': [
    'Duraklar tamam. “{finish}” düğmesine ya da Enter’a bas.',
    'Your stops are set. Press “{finish}” or hit Enter.',
  ],
  'tut.bus.why': [
    'Durak, 6 karo çevresindekileri taşır. Bilet geliri getirir ve trafiği azaltır.',
    'A stop serves everyone within 6 tiles, earns fares and cuts traffic.',
  ],

  'tut.done.title': ['Artık şehir senin', 'The city is yours now'],
  'tut.done.text': [
    'Temelleri kurdun. Sırada ne yapacağını Hedefler panelinde bulabilirsin.',
    'You’ve laid the foundations. The Goals panel has ideas for what to do next.',
  ],
  'tut.done.goals': ['Hedefleri aç', 'Open goals'],
  'tut.done.close': ['Kapat', 'Close'],
});
