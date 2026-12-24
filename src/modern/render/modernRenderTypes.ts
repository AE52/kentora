// Kentora — Renderer ve Controller arasındaki tip sözleşmesi.
import type { ModernGame } from '../sim/modernGame';
import type { ModernOverlay, ModernRoadType, ModernZoneType } from '../sim/types';
import type { TransitDraft } from './modernTransit';
import type { QualityProfile } from './quality';
import type { ModernCamera } from './modernCamera';

export type ModernRoadDrawMode = 'straight' | 'curve' | 'free';
export type ModernZoneDrawMode = 'brush' | 'rect' | 'fill';

export interface ModernPreviewCell {
  x: number;
  y: number;
  valid: boolean;
  reason?: string;
  /** Yol önizlemesi: planlanan kot (−1 tünel … +4) ve katlı geçit karosu. */
  level?: number;
  crossing?: boolean;
}

export interface ModernPreviewState {
  kind: 'road' | 'upgrade' | 'flip' | 'zone' | 'building' | 'power_line' | 'pipe' | 'bulldoze' | 'tile_buy';
  cells: ModernPreviewCell[];
  cost: number;
  label?: string;
  /** Geçersiz karo varsa oyuncuya gösterilecek kısa Türkçe gerekçe. */
  invalidReason?: string;
  roadType?: ModernRoadType;
  zoneType?: ModernZoneType;
  buildingTypeId?: string;
  /** Hizmet/altyapı yerleşim önizlemesi için kapsama yarıçapı (karo). */
  serviceRadius?: number;
  /** Eğri önizleme kontrol noktası (varsa). */
  controlPoint?: { x: number; y: number } | null;
  /** Yol aracının seçili hedef kotu (−1 tünel … +4). */
  roadLevel?: number;
}

export interface ModernFollowedVehicle {
  id: number;
  kind: 'car' | 'bus' | 'truck' | 'firetruck' | 'ambulance' | 'tram' | 'taxi';
  citizenName: string;
  roleLabel: string;
  originLabel: string;
  destLabel: string;
  speedKmh: number;
  gx: number;
  gy: number;
}

export interface IModernRenderer {
  mount(): void;
  unmount(): void;
  setGame(game: ModernGame): void;
  setOverlay(overlay: ModernOverlay): void;
  setUndergroundMode(enabled: boolean): void;
  setTileBuyMode(enabled: boolean): void;
  setPreview(preview: ModernPreviewState | null): void;
  setSelectedBuildingId(id: number | null): void;
  setHoveredCell(gx: number, gy: number): void;
  setDayTime(hour0to24: number): void;
  centerOnTile(gx: number, gy: number): void;
  screenToGrid(clientX: number, clientY: number): { gx: number; gy: number } | null;
  markDirty(): void;
  update(dtSec: number): void;
  getFps(): number;
  /** Dokunmatik gezinme için kamera erişimi. */
  readonly touchCamera: Pick<ModernCamera, 'panBy' | 'beginPinch' | 'pinchBy' | 'fling'>;
  /** Grafik kalitesi profili (yalnız çizim). */
  setQuality(profile: QualityProfile): void;
  /** Sim gününün geçen kesri (0..1): olay ekiplerinin akıcı hareketi için. */
  setDayFraction?(f: number): void;
  /** Fotoğraf Modu vb. için canlı hava durumu önizlemesi ('sunny' | 'cloudy' | 'rain' | 'fog' | 'snow' | null). */
  setWeatherPreview?(cond: string | null): void;
  /** Ekranda tıklanan konuma en yakın hareketli aracı seçer. */
  pickVehicleAtScreen?(clientX: number, clientY: number): ModernFollowedVehicle | null;
  /** Belirtilen araç kimliğini kamerayla yumuşakça takip eder (null = takibi bırak). */
  followVehicle?(id: number | null): void;
  /** Görünür veya aktif bir aracı rastgele takip etmeye başlar. */
  followRandomVehicle?(): ModernFollowedVehicle | null;
  /** Halihazırda takip edilen aracın güncel durum bilgisini döndürür. */
  getFollowedVehicle?(): ModernFollowedVehicle | null;
  /** Toplu taşıma hat aracı: yerleştirilen duraklar, güzergâh ve imleç önizlemesi (null = gizle). */
  setTransitDraft?(draft: TransitDraft | null): void;
  /** Grid hücresinin ekran (client) koordinatı. */
  gridToClient?(gx: number, gy: number): { x: number; y: number };
  /** Ekranın dört köşesinin grid konumu (sol üst → sağ üst → sağ alt → sol alt); mini harita çerçevesi. */
  getViewCorners?(): Array<{ gx: number; gy: number }>;
  /** Bilgi katmanının karo rengi (mini harita aynı renkleri kullanır). */
  overlayColorAt?(idx: number, overlay: ModernOverlay): { color: number; alpha: number } | null;
}
