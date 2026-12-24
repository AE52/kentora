# Kentora

**Build your own city, right in the browser.** No install, no account. English and Turkish.

### ▶ [Play now](https://ae52.github.io/kentora/) · [Hemen oyna](https://ae52.github.io/kentora/)

![A Kentora city by day](docs/city-day.png)

| Night | Bridges and viaducts |
|---|---|
| ![A Kentora city at night](docs/city-night.png) | ![A police car and taxis on a coastal viaduct](docs/viaduct.png) |

Kentora is an original single-player city builder. Draw roads, zone districts, connect power, water and
sewage, then keep the city running as it grows.

- **Roads and terrain:** curves, one-way streets, roundabouts, bridges, viaducts, tunnels and terraforming.
- **Living traffic:** cars queue, yield at roundabouts and get stuck when your road plan is bad.
- **Real consequences:** untreated sewage reaches your water pumps, fires spread if the truck arrives late.
- **Public transport:** bus, tram, metro, train and ferry lines, plus taxis.
- **City management:** taxes, loans, service budgets, districts and policies.
- **For new players:** a ten-step tutorial, goals and achievements.
- **Your saves:** several cities side by side, autosave, export to a file.
- **Phone and tablet:** touch controls and a small-screen layout.
- Day and night, seasons, weather, three original maps and a map editor.

Found a bug or have an idea? [Open an issue](https://github.com/AE52/kentora/issues) or
[start a discussion](https://github.com/AE52/kentora/discussions). If you enjoy the game, a star helps others find it.

## Run it yourself

Requires Node.js 20 or newer.

```bash
npm install
npm run dev      # dev server (http://localhost:5173)
npm run build    # production build (dist/)
npm test         # unit tests
```

Built with TypeScript, [PixiJS](https://pixijs.com/) v8, [Preact](https://preactjs.com/),
[Vite](https://vite.dev/) and [Vitest](https://vitest.dev/). All sound is generated with WebAudio.

### Language

The game is fully playable in **English** and **Turkish**. It starts in Turkish for Turkish-language browsers
and in English everywhere else; switch any time with the **TR / EN** toggle on the start screen or in the
in-game settings (the speaker button in the top bar). The choice is remembered in your browser.

### Controls

- **Left click:** use the selected tool · **Right / middle drag** or **WASD:** pan the map
- **Mouse wheel:** zoom in / out · **Esc:** drop the current tool
- **Space:** pause / resume

An online mode is coming soon.

---

## Türkçe

**Kendi şehrini kur.** Kentora, tarayıcıda oynanan tek kişilik bir şehir kurma oyunudur. Boş bir araziye yol
çizer, mahalleleri imara açar, elektrik, su ve kanalizasyon şebekesini kurar; okullardan hastanelere, otobüs
hatlarından metroya kadar şehrinin her katmanını sen planlarsın. Kurulum gerektirmez, kayıtlar tarayıcında
saklanır.

### Özellikler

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

### Çalıştırma

Gereksinim: Node.js 20 veya üstü.

```bash
npm install
npm run dev      # geliştirme sunucusu (http://localhost:5173)
npm run build    # üretim derlemesi (dist/)
npm test         # birim testleri
```

### Kontroller

- **Sol tık:** seçili aracı uygula · **Sağ / orta tuş sürükle** veya **WASD:** haritada gezin
- **Tekerlek:** yakınlaştır / uzaklaştır · **Esc:** aracı bırak
- **Boşluk:** duraklat / devam et

### Teknoloji

TypeScript, [PixiJS](https://pixijs.com/) v8 (izometrik çizim), [Preact](https://preactjs.com/) (arayüz),
[Vite](https://vite.dev/) (derleme) ve [Vitest](https://vitest.dev/) (testler). Tüm sesler WebAudio ile
prosedürel olarak üretilir.
