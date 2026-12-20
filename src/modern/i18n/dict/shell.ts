// Kentora kabuğu (başlangıç ekranı, sayfa başlığı) — sözlük. Her girdi [Türkçe, İngilizce].
// Kabuk dosyaları scripts/kentora-template/ altındadır; metinleri dışa aktarımla birlikte gitsin diye burada durur.
import { defineStrings } from '../define';

export const SHELL_STRINGS = defineStrings({
  'shell.docTitle': ['Kentora — Kendi şehrini kur', 'Kentora — Build your own city'],
  'shell.metaDescription': [
    'Kentora — tarayıcıda oynanan tek kişilik şehir kurma oyunu. Kendi şehrini kur.',
    'Kentora — a single-player city-building game you play in your browser. Build your own city.',
  ],
  'shell.loading': ['Yükleniyor…', 'Loading…'],
  'shell.tagline': ['Kendi şehrini kur', 'Build your own city'],
  'shell.newCity': ['Yeni Şehir', 'New City'],
  'shell.continue': ['Devam Et', 'Continue'],
  'shell.onlineSoon': ['Çevrimiçi mod yakında', 'Online mode coming soon'],
  'shell.saveUnreadable': ['Kayıtlı şehir okunamadı.', 'The saved city could not be read.'],
  'shell.saveLoadError': ['Kayıtlı şehir yüklenirken bir hata oluştu.', 'Something went wrong while loading your saved city.'],
  'shell.webglError': [
    'Grafik motoru başlatılamadı. Tarayıcınızın WebGL desteğini kontrol edin.',
    "The graphics engine couldn't start. Please check that your browser supports WebGL.",
  ],
  'shell.languageLabel': ['Dil seçimi', 'Choose language'],
});
