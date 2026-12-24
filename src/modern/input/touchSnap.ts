// Kentora — tarayıcının dokunma düzeltmesine karşı koruma.
//
// Mobil tarayıcılar parmağın yakınındaki düğmeyi hedef sayar: haritaya, "İptal" düğmesinin birkaç piksel
// dışına konan dokunuş düğmeye basılmış gibi gelir ve başlanmış hattı/çizimi siler. Noktanın altında gerçekte
// harita varsa dokunuş haritaya verilir, ardından gelen düğme tıklaması yutulur.

export function installTouchSnapGuard(canvas: HTMLCanvasElement, toMap: (e: PointerEvent) => void): () => void {
  let swallowClick = false;

  const onDown = (e: PointerEvent) => {
    swallowClick = false;
    if (e.pointerType !== 'touch' || e.target === canvas) return;
    if (document.elementFromPoint(e.clientX, e.clientY) !== canvas) return;
    swallowClick = true;
    e.stopPropagation();
    toMap(e);
  };
  const onClick = (e: MouseEvent) => {
    // detail 0: klavye ya da betikle tıklama; dokunuşla ilgisi yok
    if (!swallowClick || e.detail === 0) return;
    swallowClick = false;
    if (e.target === canvas) return;
    e.stopPropagation();
    e.preventDefault();
  };

  window.addEventListener('pointerdown', onDown, true);
  window.addEventListener('click', onClick, true);
  return () => {
    window.removeEventListener('pointerdown', onDown, true);
    window.removeEventListener('click', onClick, true);
  };
}
