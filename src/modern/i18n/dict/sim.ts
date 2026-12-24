// Kentora — sözlük: simülasyon mesajları (eylem gerekçeleri, haberler, uyarılar). Her girdi [Türkçe, İngilizce].
import { defineStrings } from '../define';

export const SIM_STRINGS = defineStrings({
  // Toplu taşıma hat türleri (varsayılan hat adı: "<tür> <no>")
  'sim.transit.kindLine.bus': ['Otobüs Hattı', 'Bus Line'],
  'sim.transit.kindLine.tram': ['Tramvay Hattı', 'Tram Line'],
  'sim.transit.kindLine.metro': ['Metro Hattı', 'Metro Line'],
  'sim.transit.kindLine.train': ['Banliyö Hattı', 'Train Line'],
  'sim.transit.kindLine.ferry': ['Vapur Hattı', 'Ferry Line'],
  'sim.transit.defaultLineName': ['{kind} {n}', '{kind} {n}'],
  // Afetler
  'sim.disaster.heatwave.name': ['Sıcak Hava Dalgası', 'Heat Wave'],
  'sim.disaster.storm.name': ['Şiddetli Fırtına', 'Severe Storm'],
  'sim.disaster.quake.name': ['Deprem', 'Earthquake'],
  // Elektrik kesintisi öncelik kademeleri (networks.ts POWER_TIER_LABELS sırası)
  'sim.powerTier.0': ['Temel hizmetler', 'Essential services'],
  'sim.powerTier.1': ['Konut', 'Residential'],
  'sim.powerTier.2': ['Ticaret/Ofis', 'Commercial/Office'],
  'sim.powerTier.3': ['Sanayi', 'Industrial'],
  // Yol kotu etiketleri (roadElevation.ts roadLevelLabel)
  'sim.roadLevel.tunnel': ['Tünel −1', 'Tunnel −1'],
  'sim.roadLevel.ground': ['Zemin', 'Ground'],
  'sim.roadLevel.bridge': ['Köprü +{level}', 'Bridge +{level}'],
  'sim.roadLevel.elevated': ['Yükseltilmiş +{level}', 'Elevated +{level}'],
  // Toplu taşıma durak türü (durak hata mesajlarında "{kind} durağı …")
  'sim.transit.stopKind.bus': ['Otobüs Hattı', 'Bus'],
  'sim.transit.stopKind.tram': ['Tramvay Hattı', 'Tram'],
  'sim.transit.stopKind.metro': ['Metro Hattı', 'Metro'],
  'sim.transit.stopKind.train': ['Tren Hattı', 'Train'],
  'sim.transit.stopKind.ferry': ['Vapur Hattı', 'Ferry'],
  // Afet duyuruları
  'sim.disaster.heatwave.announce': [
    'Şehir genelinde şiddetli sıcak hava dalgası etkili oluyor! Su ve soğutma amaçlı elektrik tüketimi yükseldi.',
    'A severe heat wave is gripping the whole city! Water use and power for cooling are up.',
  ],
  'sim.disaster.storm.announce': [
    'Kuvvetli fırtına ve sağanak trafiği yavaşlatıyor! İtfaiye ekipleri teyakkuzda, rüzgâr türbinleri tam güçte.',
    'Strong winds and heavy rain are slowing traffic! Fire crews are on alert and wind turbines are running at full power.',
  ],
  'sim.disaster.quake.announce': [
    'Şehirde hissedilir bir deprem meydana geldi! İtfaiye ve sağlık ekipleri hızla müdahale ediyor.',
    'A strong earthquake has hit the city! Fire and medical crews are responding fast.',
  ],
  // Varsayılan adlar ve etiketler
  'sim.customMap.defaultName': ['Özel Harita', 'Custom Map'],
  'sim.finance.pointLabel': ['{month} {year}', '{month} {year}'],

  // ── Eylem gerekçeleri (ModernActionResult.reason / reasonMsg) ──
  'sim.err.undoEmpty': ['Geri alınacak işlem bulunmuyor.', 'Nothing to undo.'],
  'sim.err.undoIncident': [
    '{name} yapısında olay sürüyor; ekipler işini bitirmeden geri alınamaz.',
    "There's an emergency at the {name}. You can undo it once the crews are done.",
  ],
  'sim.err.undoDamaged': [
    '{name} yangında hasar gördü; onarım bitmeden geri alınamaz.',
    'The {name} was damaged by fire. You can undo it once repairs are finished.',
  ],
  'sim.err.undoTransit': [
    '{name} bir hattın durağı ({line}). Geri almak için önce hattı kaldırın.',
    'The {name} is a stop on {line}. Remove that line first, then undo.',
  ],
  'sim.err.redoEmpty': ['Yinelenecek işlem bulunmuyor.', 'Nothing to redo.'],
  'sim.err.redoBuilding': [
    'Bu arada oraya bina yapıldı; işlem yinelenemiyor.',
    "A building has gone up there since, so this can't be redone.",
  ],
  'sim.err.redoChanged': [
    'Şehir bu arada değişti; işlem yinelenemiyor.',
    "The city has changed since, so this can't be redone.",
  ],
  'sim.err.needPop': ['{name} için {pop} nüfus ({ms}) gereklidir.', '{name} requires a population of {pop} ({ms}).'],
  'sim.err.noMoney.have': [
    'Yeterli bütçe yok (Gerekli: {cost} ₵, Mevcut: {money} ₵).',
    'Not enough money (need ₵{cost}, have ₵{money}).',
  ],
  'sim.err.noMoney.roadUpgrade': [
    'Yol yükseltmesi için yeterli bütçe yok (Gerekli: {cost} ₵).',
    'Not enough money for the road upgrade (need ₵{cost}).',
  ],
  'sim.err.noMoney.powerLine': [
    'Elektrik hattı için yeterli bütçe yok (Gerekli: {cost} ₵).',
    'Not enough money for the power line (need ₵{cost}).',
  ],
  'sim.err.noMoney.pipe': ['Boru hattı için yeterli bütçe yok (Gerekli: {cost} ₵).', 'Not enough money for the pipes (need ₵{cost}).'],
  'sim.err.noMoney.terraform': [
    'Arazi düzenlemesi için yeterli bütçe yok (Gerekli: {cost} ₵).',
    'Not enough money for terraforming (need ₵{cost}).',
  ],
  'sim.err.noMoney.loanPayoff': [
    'Krediyi kapatmak için yeterli bütçe yok (Gerekli: {cost} ₵).',
    'Not enough money to pay off the loan (need ₵{cost}).',
  ],
  'sim.err.noMoney.transitLine': [
    'Hat kurulumu için yeterli bütçe yok (Gerekli: {cost} ₵).',
    'Not enough money to open the line (need ₵{cost}).',
  ],
  'sim.err.noMoney.roundabout': [
    'Dönel kavşak dönüşümü için yeterli bütçe yok (Gerekli: {cost} ₵).',
    'Not enough money to build the roundabout (need ₵{cost}).',
  ],
  'sim.err.noMoney.tile': [
    'Harita karesi için yeterli bütçe yok (Gerekli: {cost} ₵).',
    'Not enough money for the map area (need ₵{cost}).',
  ],
  // Yollar
  'sim.err.road.invalidType': ['Geçersiz yol türü seçildi.', 'Invalid road type selected.'],
  'sim.err.road.noCells': ['Yol çizmek için en az bir karo seçilmelidir.', 'Select at least one tile to draw a road.'],
  'sim.err.road.locked': ['Seçili alan kilitli harita karesi içinde kalıyor.', 'The selection is inside a locked map area.'],
  'sim.err.road.onBuildings': [
    'Mevcut binaların üzerine yol çizilemez; önce yıkmalısınız.',
    "Roads can't be drawn over existing buildings; bulldoze them first.",
  ],
  'sim.err.road.noNewCells': ['Yol inşa edilebilecek uygun yeni karo bulunamadı.', 'No suitable new tiles to build a road on.'],
  'sim.err.road.gradeTooSteep': [
    'Yol eğimi çok dik: güzergâh {cut} birim kazı/dolgu gerektiriyor (en fazla {max}). Arazi araçlarıyla (Eğim/Yumuşat) yamacı yumuşatın ya da viyadük/tünel kullanın.',
    'The road is too steep: the route needs {cut} units of cut/fill (max {max}). Ease the slope with the terrain tools (Slope/Smooth) or use a viaduct/tunnel.',
  ],
  'sim.err.road.invalidTarget': ['Geçersiz hedef yol türü.', 'Invalid target road type.'],
  'sim.err.road.noUpgradeable': ['Yükseltilebilecek mevcut yol karosu bulunamadı.', 'No existing road tiles to upgrade.'],
  'sim.err.road.flipNeedsOneWay': [
    'Yön çevirmek için tek yönlü bir cadde veya otoyol rampası seçmelisiniz.',
    'Select a one-way street or highway ramp to reverse its direction.',
  ],
  // Yol kotları (roadElevation.ts)
  'sim.err.road.pierLimit': [
    'Eğim çok dik ve vadi çok derin — köprü ayağı sınırı (+4) aşılıyor; güzergâhı değiştirin.',
    'The slope is too steep and the valley too deep — this exceeds the bridge pier limit (+4); change the route.',
  ],
  'sim.err.road.thirdLayer': [
    'Bu karoda zaten katlı bir kesişim var; üçüncü bir yol geçirilemez.',
    "This tile already has a grade-separated crossing; a third road can't pass through.",
  ],
  'sim.err.road.crossAngle': [
    'Farklı kottaki yollar yalnızca düz ve dik açıyla kesişebilir — güzergâhı düzeltin.',
    'Roads on different levels can only cross straight and at right angles — adjust the route.',
  ],
  'sim.err.road.tooSteep': [
    'Eğim çok dik — yükseltilmiş yol kullanın (PageUp) veya güzergâhı uzatın.',
    'Too steep — use an elevated road (PageUp) or lengthen the route.',
  ],
  'sim.err.road.rampTooShort': [
    'Alt/üst geçit için rampa mesafesi yetersiz — yolu uzatın veya kotu değiştirin (PageUp/PageDown).',
    'Not enough room for the overpass/underpass ramp — lengthen the road or change the level (PageUp/PageDown).',
  ],
  'sim.err.road.groundOnWater': [
    'Su üzerinde zemin yolu yapılamaz — köprü kotu gerekli (PageUp).',
    "Ground-level roads can't be built on water — raise it to bridge level (PageUp).",
  ],
  'sim.err.road.levelJump': [
    'Kot farkı tek karoda aşılamaz — rampa için yolu uzatın.',
    "The level change can't happen within one tile — lengthen the road to fit a ramp.",
  ],
  'sim.err.road.tunnelPortalWater': [
    'Tünel ağzı su üzerinde olamaz — tüneli kıyıdan başlatın.',
    "A tunnel entrance can't be on water — start the tunnel from the shore.",
  ],
  // İmar
  'sim.err.zone.locked': ['Kilitli harita karesine imar uygulanamaz.', "Locked map areas can't be zoned."],
  'sim.err.zone.highwayOnly': [
    'Otoyol kenarına doğrudan imar yapılamaz; önce cadde bağlayın.',
    "Land along a highway can't be zoned directly; connect a street first.",
  ],
  'sim.err.zone.noRoad': [
    'İmar yalnızca caddeye ≤4 karo mesafedeki uygun arsalara uygulanabilir.',
    'Zoning only applies to suitable lots within 4 tiles of a street.',
  ],
  'sim.err.zone.water': ['Su alanlarına imar yapılamaz.', "Water can't be zoned."],
  'sim.err.zone.nothing': ['Seçili alanda imar değiştirilecek uygun karo yok.', 'No tiles in the selection can be rezoned.'],
  // Yapılar
  'sim.err.bld.unknown': ['Bilinmeyen yapı tanımı.', 'Unknown building type.'],
  'sim.err.bld.zoneDirect': [
    'İmar binaları doğrudan yerleştirilemez; bölge boyayarak kendiliğinden gelişir.',
    "Zoned buildings can't be placed directly; paint a zone and they grow on their own.",
  ],
  'sim.err.bld.pylonTool': [
    'Elektrik direği hattı için elektrik hattı aracını (placePowerLine) kullanın.',
    'Use the power line tool to place pylons.',
  ],
  'sim.err.bld.outOfBounds': ['Yapı harita sınırları dışına taşıyor.', 'The building extends past the edge of the map.'],
  'sim.err.bld.locked': ['Kilitli harita karesine yapı yerleştirilemez.', "Buildings can't be placed in a locked map area."],
  'sim.err.bld.occupied': ['Bu alanda başka bir yapı bulunuyor.', 'Another building is already here.'],
  'sim.err.bld.onRail': [
    'Bu karodan demiryolu geçiyor; ray üzerine yapı kurulamaz.',
    "A railway runs through this tile; you can't build on the tracks.",
  ],
  'sim.err.bld.onRoad': ['Yol üzerine bina yerleştirilemez.', "Buildings can't be placed on a road."],
  'sim.err.bld.onWater': ['Su üzerine bu yapı yerleştirilemez.', "This building can't be placed on water."],
  'sim.err.bld.shoreline': [
    '{name} kıyı şeridine (en az yarısı karada olacak şekilde) yerleştirilmelidir.',
    '{name} must be placed on the shoreline (with at least half of it on land).',
  ],
  'sim.err.bld.needWater': [
    '{name} mutlaka deniz veya nehir kıyısına yerleştirilmelidir.',
    '{name} must be placed on a sea or river shore.',
  ],
  'sim.err.bld.needRoad': ['{name} için yakında yol bağlantısı gereklidir.', '{name} needs a road connection nearby.'],
  'sim.err.bld.tooSteep': [
    'Arazi bu yapı için çok eğimli (taban farkı {relief}, en fazla {max}). Önce Arazi → Düzle aracını kullanın.',
    'The ground is too steep for this building (height difference {relief}, max {max}). Use Terrain → Level first.',
  ],
  // Elektrik ve borular
  'sim.err.power.waterSpan': [
    'Su üzerindeki tel açıklığı çok uzun ({span} karo, en fazla {max}) — direkler suya dikilemez; hattı daha dar bir geçitten çekin.',
    "The span over water is too long ({span} tiles, max {max}) — pylons can't stand in water; cross at a narrower point.",
  ],
  'sim.err.power.locked': ['Kilitli harita karesine elektrik hattı çekilemez.', "Power lines can't run through a locked map area."],
  'sim.err.power.blocked': [
    'Elektrik direği bina veya imarlı alan üzerine yerleştirilemez; boş karolar seçin.',
    "Pylons can't be placed on buildings or zoned land; pick empty tiles.",
  ],
  'sim.err.power.noCells': ['Elektrik direği yerleştirilecek uygun yeni karo yok.', 'No suitable new tiles for pylons.'],
  'sim.err.pipe.locked': ['Kilitli harita karesine su borusu döşenemez.', "Pipes can't be laid in a locked map area."],
  'sim.err.pipe.noCells': ['Su/kanalizasyon borusu döşenecek yeni karo yok.', 'No new tiles to lay water/sewage pipes on.'],
  // Arazi düzenleme
  'sim.err.terra.invalidTool': ['Geçersiz arazi düzenleme aracı seçildi.', 'Invalid terraforming tool selected.'],
  'sim.err.terra.noCells': ['Düzenlenecek en az bir karo seçilmelidir.', 'Select at least one tile to terraform.'],
  'sim.err.terra.locked': ['Kilitli harita karesinde arazi düzenlenemez.', "You can't terraform in a locked map area."],
  'sim.err.terra.protected': [
    'Bina veya yol bulunan karolarda arazi düzenlemesi yapılamaz.',
    "Tiles with buildings or roads can't be terraformed.",
  ],
  'sim.err.terra.noSuitable': ['Arazi düzenlemesi için uygun karo bulunamadı.', 'No suitable tiles to terraform.'],
  'sim.err.terra.noChange': ['Seçili alanda uygulanabilecek arazi değişikliği yok.', 'Nothing to change in the selected area.'],
  'sim.err.terra.brushOutside': ['Fırça harita dışında.', 'The brush is outside the map.'],
  'sim.err.terra.alreadyFlat': ['Bu alan zaten düz.', 'This area is already flat.'],
  // Yıkım
  'sim.err.bulldoze.nothing': [
    'Seçili alanda yıkılacak yapı, yol veya hat bulunamadı.',
    'Nothing to bulldoze in the selected area.',
  ],
  // Krediler
  'sim.err.loan.invalid': ['Geçersiz kredi paketi seçildi.', 'Invalid loan selected.'],
  'sim.err.loan.active': ['{name} zaten aktif durumda.', '{name} is already active.'],
  'sim.err.loan.noneActive': ['Geri ödenecek aktif kredi bulunamadı.', 'No active loan to repay.'],
  // Toplu taşıma
  'sim.err.transit.invalidKind': ['Geçersiz toplu taşıma türü.', 'Invalid public transport type.'],
  'sim.err.transit.minStops': ['Toplu taşıma hattı için en az 2 durak gereklidir.', 'A transit line needs at least 2 stops.'],
  'sim.err.transit.stopN': ['Durak {n}: {reason}', 'Stop {n}: {reason}'],
  'sim.err.transit.distinctStops': ['En az 2 farklı durak seçilmelidir.', 'Select at least 2 different stops.'],
  'sim.err.transit.lineNotFound': ['Toplu taşıma hattı bulunamadı.', 'Transit line not found.'],
  'sim.err.transit.deleteNotFound': ['Silinecek toplu taşıma hattı bulunamadı.', 'The transit line to delete was not found.'],
  'sim.err.transit.stationGone': [
    'Durak {n}: {station} yıkılmış — hat çalışamıyor.',
    'Stop {n}: the {station} has been demolished — the line cannot run.',
  ],
  'sim.err.stop.outOfBounds': ['Durak harita sınırları dışında kalıyor.', 'The stop is outside the map.'],
  'sim.err.stop.locked': [
    'Kilitli harita karesine toplu taşıma durağı konamaz.',
    "Transit stops can't be placed in a locked map area.",
  ],
  'sim.err.stop.onHighway': [
    '{kind} durağı otoyola konamaz; şehir içi bir yol seçin.',
    "{kind} stops can't be placed on a highway; pick a city street.",
  ],
  'sim.err.stop.onCrossing': [
    '{kind} durağı üst/alt geçit kesişimine konamaz; geçidin bir karo ötesini seçin.',
    "{kind} stops can't be placed on an overpass/underpass crossing; pick a tile just past it.",
  ],
  'sim.err.stop.onElevated': [
    '{kind} durağı viyadük veya tünel üzerine konamaz.',
    "{kind} stops can't be placed on a viaduct or in a tunnel.",
  ],
  'sim.err.stop.needRoad': [
    '{kind} durağı bir yolun üzerine konmalıdır — yol karosuna tıklayın.',
    '{kind} stops must be placed on a road — click a road tile.',
  ],
  'sim.err.stop.metroOnWater': ['Metro istasyon girişi su üzerine kurulamaz.', "A metro entrance can't be built on water."],
  'sim.err.stop.metroOnBuilding': [
    'Metro girişi bina üzerine konamaz; yol, kaldırım ya da boş arsa seçin.',
    "A metro entrance can't be placed on a building; pick a road, sidewalk or empty lot.",
  ],
  'sim.err.stop.metroOnHighway': ['Metro girişi otoyol üzerine konamaz.', "A metro entrance can't be placed on a highway."],
  'sim.err.stop.trainNoStation': [
    'Tren hattı için önce bir {station} kurun; tren durakları garlara konur.',
    'Build a {station} first; train stops go on stations.',
  ],
  'sim.err.stop.trainNeedStation': [
    'Tren durağı bir {station} üzerine konmalıdır — gara tıklayın.',
    'Train stops must be placed on a {station} — click the station.',
  ],
  'sim.err.stop.ferryNoPier': [
    'Vapur hattı için önce kıyıya bir {pier} kurun.',
    'Build a {pier} on the shore first to run a ferry line.',
  ],
  'sim.err.stop.ferryNeedPier': [
    'Vapur durağı bir {pier} üzerine konmalıdır — iskeleye tıklayın.',
    'Ferry stops must be placed on a {pier} — click the pier.',
  ],
  'sim.err.stop.ferryNoWater': ['Bu {pier} suya bakmıyor; vapur yanaşamaz.', "This {pier} doesn't face open water; ferries can't dock."],
  'sim.err.route.bus': [
    'Durak {a} → Durak {b}: otobüsün izleyebileceği bir yol bağlantısı yok (tek yön kurallarını da kontrol edin).',
    'Stop {a} → Stop {b}: no road connection a bus can follow (check one-way rules too).',
  ],
  'sim.err.route.tram': [
    'Durak {a} → Durak {b}: tramvay rayı döşenebilecek bir yol bağlantısı yok (tramvay otoyola giremez).',
    "Stop {a} → Stop {b}: no road connection to lay tram track on (trams can't use highways).",
  ],
  'sim.err.route.train': [
    'Durak {a} → Durak {b}: garlar arasında demiryolu döşenecek boş güzergâh bulunamadı (bina, su ve otoyollar engel olur).',
    'Stop {a} → Stop {b}: no clear route for railway between the stations (buildings, water and highways block it).',
  ],
  'sim.err.route.ferry': [
    'Durak {a} → Durak {b}: iskeleler arasında su yolu bağlantısı yok.',
    'Stop {a} → Stop {b}: no waterway connection between the piers.',
  ],
  'sim.err.route.generic': ['Durak {a} → Durak {b}: güzergâh bulunamadı.', 'Stop {a} → Stop {b}: no route found.'],
  // Kavşaklar
  'sim.err.junction.locked': [
    'Kavşak ayarı yalnızca açık harita alanındaki yollarda yapılabilir.',
    'Intersections can only be configured on roads in unlocked map areas.',
  ],
  'sim.err.junction.noRoad': [
    'Kavşak ayarı yapmak için bir yol karosu seçmelisiniz.',
    'Select a road tile to configure an intersection.',
  ],
  // Mahalleler
  'sim.err.district.max': ['En fazla 255 mahalle oluşturulabilir.', 'You can create at most 255 districts.'],
  'sim.err.district.selectedNotFound': ['Seçili mahalle bulunamadı.', 'The selected district was not found.'],
  'sim.err.district.noCells': ['Mahalle boyanacak uygun yeni karo bulunamadı.', 'No suitable new tiles to paint the district on.'],
  'sim.err.district.emptyName': ['Mahalle adı boş olamaz.', "The district name can't be empty."],
  'sim.err.district.notFound': ['Mahalle bulunamadı.', 'District not found.'],
  'sim.err.district.invalidPolicy': ['Geçersiz mahalle politikası.', 'Invalid district policy.'],
  'sim.err.district.invalidSpec': ['Geçersiz mahalle uzmanlaşması seçildi.', 'Invalid district specialization selected.'],
  'sim.err.district.deleteNotFound': ['Silinecek mahalle bulunamadı.', 'The district to delete was not found.'],
  // Hava durumu, afet, harita kareleri, kayıt
  'sim.err.weather.invalid': ['Geçersiz hava durumu seçildi.', 'Invalid weather selected.'],
  'sim.err.disaster.invalid': ['Geçersiz afet türü seçildi.', 'Invalid disaster type selected.'],
  'sim.err.tile.invalid': ['Geçersiz harita karesi koordinatı.', 'Invalid map area coordinates.'],
  'sim.err.tile.alreadyOpen': ['Bu harita karesi zaten açık.', 'This map area is already unlocked.'],
  'sim.err.tile.notAdjacent': [
    'Yeni kare yalnızca mevcut açık bir harita karesine bitişik olabilir.',
    'A new map area must border one that is already unlocked.',
  ],
  'sim.err.tile.needMilestone': [
    'Yeni harita karesi açmak için bir sonraki kilometre taşına ulaşmalısınız.',
    'Reach the next milestone to unlock another map area.',
  ],

  // ── Şehir akışı gönderileri (ModernCitizenPost.text / msg) ──
  'sim.news.cityFounded': [
    '{city} yeni yerleşim planı onaylandı! İlk caddeleri, elektriği ve suyu kurmaya hazırız.',
    "The settlement plan for {city} is approved! We're ready to build the first streets, power and water.",
  ],
  'sim.news.loanTaken': [
    'Belediye {name} kullandı (+{principal} ₵). Aylık taksit: {payment} ₵.',
    'City Hall took out the {name} (+₵{principal}). Monthly installment: ₵{payment}.',
  ],
  'sim.news.loanRepaid': [
    '{name} tamamen kapatıldı! Şehir bütçesi faiz yükünden kurtuldu.',
    'The {name} is fully repaid! The city budget is free of the interest burden.',
  ],
  'sim.news.transitOpened': [
    'Yeni {line} ({stops} durak) hizmete girdi! Trafik yükü azalıyor.',
    'The new {line} ({stops} {stops|stop|stops}) is now in service! Traffic is easing.',
  ],
  'sim.news.transitOpenedRail': [
    'Yeni {line} ({stops} durak) hizmete girdi! {cells} karo demiryolu döşendi. Trafik yükü azalıyor.',
    'The new {line} ({stops} {stops|stop|stops}) is now in service! {cells} {cells|tile|tiles} of railway laid. Traffic is easing.',
  ],
  'sim.news.transitOpenedTram': [
    'Yeni {line} ({stops} durak) hizmete girdi! {cells} karo yola tramvay rayı döşendi. Trafik yükü azalıyor.',
    'The new {line} ({stops} {stops|stop|stops}) is now in service! {cells} {cells|tile|tiles} of tram track laid on the streets. Traffic is easing.',
  ],
  'sim.news.districtSpec': [
    '{district} mahallesi "{spec}" uzmanlaşmasına geçti! ({effect})',
    '{district} now specializes in "{spec}"! ({effect})',
  ],
  'sim.news.disasterAlert': ['AFET UYARISI — {name}: {text}', 'DISASTER ALERT — {name}: {text}'],
  'sim.news.disasterOver': [
    '{name} sona erdi! İtfaiye ve sağlık ekiplerimizin koordineli çalışmasıyla şehir hızla toparlandı.',
    'The {name} is over! Thanks to the coordinated work of our fire and medical crews, the city recovered quickly.',
  ],
  'sim.news.tileBought': [
    'Belediye yeni imar bölgesini satın aldı! Şehrimiz yeni ufuklara genişliyor.',
    'City Hall bought a new map area! Our city is expanding to new horizons.',
  ],
  'sim.news.milestone': [
    'Kilometre Taşı: {name} ({pop} nüfus)! +{grant} ₵ hibe — {summary}',
    'Milestone: {name} ({pop} population)! +₵{grant} grant — {summary}',
  ],
  'sim.news.happyGrowth': [
    '{city} her geçen gün güzelleşiyor! Yeni komşular, canlı caddeler ve düzenli hizmetler harika.',
    '{city} gets better every day! New neighbors, lively streets and reliable services — wonderful.',
  ],
  // Uyarılar (şehir akışı)
  'sim.warn.highTax': [
    'Vergiler çok yükseldi! Aileler ve işletmeler başka şehirlere taşınmayı düşünüyor.',
    'Taxes are way too high! Families and businesses are thinking about moving to other cities.',
  ],
  'sim.warn.powerDeficit': [
    '⚡ Elektrik açığı ({prod}/{use} MW)! Yeni bir santral veya rüzgâr türbini ekleyin.',
    '⚡ Power shortage ({prod}/{use} MW)! Add a new power plant or wind turbine.',
  ],
  'sim.warn.waterDeficit': [
    '💧 Su açığı ({prod}/{use} m³)! Yeni bir su pompası veya su kulesi ekleyin.',
    '💧 Water shortage ({prod}/{use} m³)! Add a new water pump or water tower.',
  ],
  'sim.warn.sewageDeficit': [
    '🚰 Kanalizasyon açığı ({cap}/{use} m³)! Yeni bir arıtma tesisi veya deşarj ekleyin.',
    '🚰 Sewage overload ({cap}/{use} m³)! Add a new treatment plant or outfall.',
  ],
  'sim.warn.noPower': [
    'Elektrik kesintisi yaşanıyor ({n} bina)! Santral kapasitesini ve direk hatlarını kontrol etmeliyiz.',
    'Power outage ({n} {n|building|buildings})! We need to check power plant capacity and power lines.',
  ],
  'sim.warn.noWater': [
    'Musluklardan su akmıyor ({n} bina)! Su pompası/kulesi ve yeraltı boru hattı gerekiyor.',
    'The taps have run dry ({n} {n|building|buildings})! We need water pumps/towers and underground pipes.',
  ],
  'sim.warn.noSewage': [
    'Kanalizasyon kapasitesi yetersiz ({n} bina)! Deşarj veya arıtma tesisi bağlanmalı.',
    'Sewage capacity is too low ({n} {n|building|buildings})! Connect an outfall or treatment plant.',
  ],
  // Harita dış bağlantı adları (mapGen.ts / networks.ts; araç takip kartında yolculuk ucu olarak görünür)
  'sim.place.highwayEntry': ['Otoyol Girişi', 'Highway Entrance'],
  'sim.place.westHighway': ['Batı Otoyol Bağlantısı', 'West Highway Link'],
  'sim.place.eastHighway': ['Doğu Otoyol Bağlantısı', 'East Highway Link'],
  'sim.place.northHighway': ['Kuzey Otoyol Bağlantısı', 'North Highway Link'],
  'sim.place.westRail': ['Batı Demiryolu Hattı', 'West Rail Line'],
  'sim.place.eastRail': ['Doğu Demiryolu Hattı', 'East Rail Line'],
  'sim.place.northRail': ['Kuzey Demiryolu Hattı', 'North Rail Line'],
  'sim.place.southRail': ['Güney Demiryolu Hattı', 'South Rail Line'],
  'sim.place.southSea': ['Güney Deniz Yolu', 'Southern Sea Lane'],
  'sim.place.marmarSea': ['Marmar Deniz Yolu', 'Marmar Sea Lane'],
  'sim.place.westDeltaHighway': ['Batı Delta Otoyolu', 'West Delta Highway'],
  'sim.place.eastDeltaHighway': ['Doğu Delta Otoyolu', 'East Delta Highway'],
  'sim.place.deltaMouth': ['Delta Nehir Ağzı', 'Delta River Mouth'],
  'sim.place.northValleyHighway': ['Kuzey Vadi Otoyolu', 'North Valley Highway'],
  'sim.place.southValleyHighway': ['Güney Vadi Otoyolu', 'South Valley Highway'],
  'sim.place.northValleyRail': ['Kuzey Vadi Demiryolu', 'North Valley Railway'],
  'sim.place.southValleyRail': ['Güney Vadi Demiryolu', 'South Valley Railway'],
  'sim.place.bozdagRiver': ['Bozdağ Nehir Geçidi', 'Bozdag River Pass'],
});
