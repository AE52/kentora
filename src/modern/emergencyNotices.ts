// Kentora — Yangın/suç bildirim listesi: sim hızlı akarken bile her olay oyuncunun okuyabileceği kadar ekranda kalır.

import { unitEtaDays, type IncidentKind, type IncidentOutcome, type IncidentWait } from './sim/emergencies';
import type { ModernCityState } from './sim/types';

export interface EmergencyNotice {
  id: number;
  kind: IncidentKind;
  flavor: number;
  defId: string;
  /** Kameranın gideceği karo. */
  x: number;
  y: number;
  status: 'enroute' | 'working' | IncidentWait | IncidentOutcome;
  /** Yoldaki ekibin varışına kalan gün. */
  eta: number;
  damage: number;
  done: boolean;
}

/** Biten olayın bildirimi gerçek zamanda bu kadar (ms) daha görünür. */
const DONE_LINGER_MS = 7000;
const MAX_NOTICES = 8;

export class EmergencyNotices {
  list: EmergencyNotice[] = [];
  private expiry = new Map<number, number>();
  private lastSeenId = 0;

  /** Yeni oyun/yükleme: süren olaylar listelenir ama "yeni" sayılmaz. */
  reset(state: ModernCityState | null): void {
    this.list = [];
    this.expiry.clear();
    this.lastSeenId = (state?.emergencies?.nextId ?? 1) - 1;
    if (state) this.sync(state, 0);
  }

  /** Durumla eşitler. Dönen: bu çağrıda ilk kez görülen olay türleri ve listenin değişip değişmediği. */
  sync(state: ModernCityState, nowMs: number): { started: IncidentKind[]; changed: boolean } {
    const em = state.emergencies;
    const started: IncidentKind[] = [];
    if (!em) return { started, changed: false };
    const before = this.list;
    const next: EmergencyNotice[] = [];
    for (const i of em.incidents) {
      if (i.id > this.lastSeenId) started.push(i.kind);
      next.push({
        id: i.id,
        kind: i.kind,
        flavor: i.flavor,
        defId: i.defId,
        x: i.x + i.w * 0.5,
        y: i.y + i.h * 0.5,
        status: i.phase === 'waiting' ? (i.wait ?? 'busy') : i.phase,
        eta: i.unit ? unitEtaDays(i.unit, state.tick) : 0,
        damage: Math.round(i.damage),
        done: false,
      });
    }
    for (const r of em.recent) {
      const known = before.find((n) => n.id === r.id);
      // Aynı karede başlayıp biten (çok hızlı akan) olay da gösterilir
      if (!known && r.id <= this.lastSeenId) continue;
      if (!known) started.push(r.kind);
      let until = this.expiry.get(r.id);
      if (until === undefined) {
        until = nowMs + DONE_LINGER_MS;
        this.expiry.set(r.id, until);
      }
      if (nowMs >= until) continue;
      next.push({
        id: r.id,
        kind: r.kind,
        flavor: r.flavor,
        defId: r.defId,
        x: r.x,
        y: r.y,
        status: r.outcome,
        eta: 0,
        damage: r.damage,
        done: true,
      });
    }
    for (const id of this.expiry.keys()) {
      if (!em.recent.some((r) => r.id === id)) this.expiry.delete(id);
    }
    this.lastSeenId = Math.max(this.lastSeenId, em.nextId - 1);
    // Süren olaylar üstte (yangın önce), bitenler altta; en yeni önce
    next.sort((a, b) => Number(a.done) - Number(b.done) || (a.kind === b.kind ? b.id - a.id : a.kind === 'fire' ? -1 : 1));
    if (next.length > MAX_NOTICES) next.length = MAX_NOTICES;
    const changed =
      next.length !== before.length ||
      next.some((n, k) => n.id !== before[k].id || n.status !== before[k].status || n.eta !== before[k].eta || n.damage !== before[k].damage);
    this.list = next;
    return { started, changed };
  }
}
