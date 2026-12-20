# Kentora

**Kendi şehrini kur.** Kentora, tarayıcıda oynanan tek kişilik bir şehir kurma oyunudur. Boş bir araziye yol
çizer, mahalleleri imara açar, elektrik, su ve kanalizasyon şebekesini kurar; okullardan hastanelere, otobüs
hatlarından metroya kadar şehrinin her katmanını sen planlarsın. Kurulum gerektirmez, kayıtlar tarayıcında
saklanır.

## Özellikler

- **Yol ağı:** düz ve eğri yollar, tek yönlü caddeler, bulvarlar ve otoyollar; engebeli arazide **köprü**,
  **viyadük** ve **tünel**.
- **İmar:** konut, ticaret, sanayi ve ofis bölgeleri; talebe göre büyüyen ve seviye atlayan binalar.
- **Altyapı:** **elektrik** santralleri ve iletim hatları, **su** pompaları, **kanalizasyon** ve arıtma; elektrik
  açığında öncelikli ve dönüşümlü kesintiler.
- **Hizmetler:** sağlık, itfaiye, polis, eğitim, çöp toplama, parklar ve meydanlar.
- **Toplu taşıma:** otobüs, tramvay, metro ve tren hatları; duraklar, aktarma noktaları ve yolcu sayıları.
- **Trafik:** şerit takibi yapan araçlar, kavşaklarda kuyruk ve geçiş hakkı, trafik yoğunluğu katmanı.
- **Bütçe:** bölge bazlı vergiler, hizmet giderleri, gelir-gider dengesi ve krediler.
- **Mahalle politikaları:** semtler oluşturup her birine ayrı politikalar uygula.
- **Gece-gündüz döngüsü:** pencere ışıkları, sokak lambaları ve gece renk derecelendirmesi.
- **Mevsimler ve hava durumu:** yağmur, kar ve mevsime göre değişen manzara.
- Üç özgün harita, harita düzenleyici, kilometre taşları ve prosedürel ses.

**Çevrimiçi mod yakında.**

## Çalıştırma

Gereksinim: Node.js 20 veya üstü.

```bash
npm install
npm run dev      # geliştirme sunucusu (http://localhost:5173)
npm run build    # üretim derlemesi (dist/)
npm test         # birim testleri
```

## Kontroller

- **Sol tık:** seçili aracı uygula · **Sağ / orta tuş sürükle** veya **WASD:** haritada gezin
- **Tekerlek:** yakınlaştır / uzaklaştır · **Esc:** aracı bırak
- **Boşluk:** duraklat / devam et

## Teknoloji

TypeScript, [PixiJS](https://pixijs.com/) v8 (izometrik çizim), [Preact](https://preactjs.com/) (arayüz),
[Vite](https://vite.dev/) (derleme) ve [Vitest](https://vitest.dev/) (testler). Tüm sesler WebAudio ile
prosedürel olarak üretilir.

---

## English

**Kentora** is a single-player city-building game that runs in the browser. Lay out roads (with bridges and
tunnels), zone residential, commercial, industrial and office districts, build power, water and sewage
networks, provide services, run bus/tram/metro/train lines, watch lane-level traffic, balance your budget,
set district policies and enjoy day-night cycles and seasons. Saves are kept in your browser's local storage.

```bash
npm install
npm run dev
```

An online mode is coming soon. The user interface is in Turkish.
