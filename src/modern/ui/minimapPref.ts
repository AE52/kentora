// Kentora — mini haritanın açık/kapalı tercihi (tarayıcıda saklanır, şehirden bağımsız).
const KEY = 'kentora_minimap_v1';
const NARROW_PX = 700;
/** Yatay tutulan telefon: haritaya yer kalsın. */
const SHORT_PX = 500;

/** Kayıtlı tercih; yoksa geniş ekranda açık, telefon boyutunda kapalı. */
export function loadMinimapOpen(): boolean {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw === '1' || raw === '0') return raw === '1';
  } catch {
    // depolama kapalı olabilir
  }
  return typeof window === 'undefined' || (window.innerWidth >= NARROW_PX && window.innerHeight >= SHORT_PX);
}

export function saveMinimapOpen(open: boolean): void {
  try {
    localStorage.setItem(KEY, open ? '1' : '0');
  } catch {
    // depolama kapalı olabilir
  }
}
