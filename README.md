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
- **Su kirliliği:** arıtmasız deşarj suda yayılır; yakındaki pompa kirli su çeker. Yerleştirirken beklenen kalite yazar.
- **Hizmetler:** sağlık, itfaiye, polis, eğitim, çöp toplama, parklar ve meydanlar.
- **Yangın ve suç:** itfaiye ve polis ekipleri olay yerine yol ağından gider; geciken yangın yayılır, bina yıkılır.
- **Toplu taşıma:** otobüs, tramvay, metro ve tren hatları; duraklar, aktarma noktaları ve yolcu sayıları.
- **Taksi:** her taksi durağı, toplu taşımanın zayıf olduğu mahallelere araç çıkarır ve ücret geliri getirir.
- **Trafik:** şerit takibi yapan araçlar, kavşaklarda kuyruk ve geçiş hakkı, trafik yoğunluğu katmanı.
- **Bütçe:** bölge bazlı vergiler, hizmet giderleri, gelir-gider dengesi ve krediler.
- **Mahalle politikaları:** semtler oluşturup her birine ayrı politikalar uygula.
- **Gece-gündüz döngüsü:** pencere ışıkları, sokak lambaları ve gece renk derecelendirmesi.
- **Mevsimler ve hava durumu:** yağmur, kar ve mevsime göre değişen manzara.
- Üç özgün harita, harita düzenleyici, kilometre taşları ve prosedürel ses.
- **Türkçe ve İngilizce arayüz:** başlangıç ekranından ya da oyun içi ayarlardan anında dil değiştirme.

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
npm run dev      # dev server (http://localhost:5173)
npm run build    # production build (dist/)
npm test         # unit tests
```

### Language

The game is fully playable in **English** and **Turkish**. It starts in Turkish for Turkish-language browsers
and in English everywhere else; switch any time with the **TR / EN** toggle on the start screen or in the
in-game settings (the speaker button in the top bar). The choice is remembered in your browser.

### Controls

- **Left click:** use the selected tool · **Right / middle drag** or **WASD:** pan the map
- **Mouse wheel:** zoom in / out · **Esc:** drop the current tool
- **Space:** pause / resume

An online mode is coming soon.
