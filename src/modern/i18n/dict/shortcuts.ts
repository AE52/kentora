// Kentora — sözlük: klavye kısayolları penceresi. Her girdi [Türkçe, İngilizce].
import { defineStrings } from '../define';

export const SHORTCUT_STRINGS = defineStrings({
  'sc.title': ['Klavye kısayolları', 'Keyboard shortcuts'],
  'sc.close': ['Kapat', 'Close'],
  'sc.open': ['⌨ Klavye kısayolları', '⌨ Keyboard shortcuts'],
  'sc.or': ['ya da', 'or'],

  'sc.group.build': ['İnşa', 'Build'],
  'sc.group.edit': ['Düzenle ve çiz', 'Edit and draw'],
  'sc.group.time': ['Zaman', 'Time'],
  'sc.group.panels': ['Paneller', 'Panels'],
  'sc.group.camera': ['Kamera', 'Camera'],

  'sc.key.space': ['Boşluk', 'Space'],
  'sc.key.mouse.drag': ['Sağ ya da orta tuşla sürükle', 'Right- or middle-drag'],
  'sc.key.mouse.wheel': ['Fare tekerleği', 'Mouse wheel'],

  'sc.cat.roads': ['Yollar', 'Roads'],
  'sc.cat.zones': ['İmar', 'Zoning'],
  'sc.cat.power': ['Elektrik', 'Electricity'],
  'sc.cat.water': ['Su ve kanalizasyon', 'Water and sewage'],
  'sc.cat.services': ['Hizmetler', 'Services'],
  'sc.cat.park': ['Parklar', 'Parks'],
  'sc.cat.transit': ['Toplu taşıma', 'Transport'],
  'sc.cat.terraform': ['Arazi', 'Terrain'],
  'sc.cat.bulldoze': ['Yıkım', 'Bulldoze'],

  'sc.undo': ['Son işlemi geri al', 'Undo last action'],
  'sc.redo': ['Geri alınanı yinele', 'Redo'],
  'sc.save': ['Kaydet', 'Save'],
  'sc.roadUp': ['Yolu bir kat yükselt', 'Raise road one level'],
  'sc.roadDown': ['Yolu bir kat alçalt', 'Lower road one level'],
  'sc.axisLock': ['Çizerken basılı tut: düz çizgi', 'Hold while drawing: straight line'],
  'sc.finishLine': ['Toplu taşıma hattını tamamla', 'Finish the transport line'],

  'sc.pause': ['Duraklat / devam et', 'Pause / resume'],
  'sc.speed1': ['Normal hız', 'Normal speed'],
  'sc.speed2': ['Hızlı', 'Fast'],
  'sc.speed3': ['Çok hızlı', 'Fastest'],

  'sc.budget': ['Bütçe', 'Budget'],
  'sc.goals': ['Hedefler', 'Goals'],
  'sc.overlays': ['Bilgi katmanları', 'Info views'],
  'sc.minimap': ['Mini harita', 'Minimap'],
  'sc.photo': ['Fotoğraf modu (arayüzü gizle)', 'Photo mode (hide interface)'],
  'sc.help': ['Bu pencere', 'This window'],
  'sc.escape': ['Aracı bırak ya da paneli kapat', 'Drop the tool or close a panel'],

  'sc.pan': ['Haritayı kaydır', 'Move the map'],
  'sc.panArrows': ['Haritayı kaydır', 'Move the map'],
  'sc.panDrag': ['Haritayı sürükle', 'Drag the map'],
  'sc.zoom': ['Yakınlaş / uzaklaş', 'Zoom in / out'],
});
