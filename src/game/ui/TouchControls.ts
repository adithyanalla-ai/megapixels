import { resetTouchState, touchState } from '../player/TouchState';

type BtnId = 'left' | 'right' | 'jump' | 'interact';

/**
 * CLASSIC TOUCH CONTROLS — the old on-screen buttons, kept only as an optional accessibility preference
 * (pause menu -> CONTROLS).  They do not exist in the DOM unless the player selects them; the default mobile scheme
 * is the swipe / tap MobileGestureController.
 *
 * DOM overlay controls (multitouch safe: each button owns its own pointer).  All state is cleared on blur,
 * visibility change, pointer cancel and lost capture so inputs can never get stuck.
 */
export class TouchControls {
  private buttons = new Map<BtnId, HTMLElement>();
  private pointers = new Map<number, BtnId>();
  private layer: HTMLElement;
  private cleanup: Array<() => void> = [];

  constructor(host: HTMLElement, private app: HTMLElement) {
    const layer = document.createElement('div');
    layer.id = 'touch-layer';
    layer.setAttribute('aria-label', 'Touch controls');
    host.appendChild(layer);
    this.layer = layer;
    const defs: Array<[BtnId, string, string]> = [
      ['left', '◀', 'Move left'],
      ['right', '▶', 'Move right'],
      ['jump', 'JUMP', 'Jump'],
      ['interact', 'ENTER', 'Enter'],
    ];
    for (const [id, label, aria] of defs) {
      const el = document.createElement('div');
      el.className = `tbtn${id === 'jump' || id === 'interact' ? ' wide' : ''}${id === 'interact' ? ' hidden' : ''}`;
      el.dataset.b = id;
      el.setAttribute('role', 'button');
      el.setAttribute('aria-label', aria);
      el.textContent = label;
      el.addEventListener('pointerdown', (e) => this.down(e, id, el));
      el.addEventListener('pointerup', (e) => this.up(e, id, el));
      el.addEventListener('pointercancel', (e) => this.up(e, id, el));
      el.addEventListener('lostpointercapture', (e) => this.up(e, id, el));
      el.addEventListener('contextmenu', (e) => e.preventDefault());
      layer.appendChild(el);
      this.buttons.set(id, el);
    }
    const onBlur = () => this.releaseAll();
    const onVis = () => { if (document.hidden) this.releaseAll(); };
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pagehide', onBlur);
    this.cleanup.push(
      () => window.removeEventListener('blur', onBlur),
      () => document.removeEventListener('visibilitychange', onVis),
      () => window.removeEventListener('pagehide', onBlur),
    );
  }

  /** Removes the buttons, their listeners and the overlay container entirely. */
  dispose(): void {
    this.enable(false);
    this.cleanup.forEach((f) => f());
    this.cleanup = [];
    this.layer.remove();
    this.buttons.clear();
  }

  enable(on: boolean): void {
    touchState.enabled = on;
    this.app.classList.toggle('touch', on);
    if (!on) this.releaseAll();
  }

  private set(id: BtnId, v: boolean): void {
    touchState[id] = v;
    this.buttons.get(id)?.classList.toggle('on', v);
  }

  private down(e: PointerEvent, id: BtnId, el: HTMLElement): void {
    e.preventDefault();
    touchState.lastInput = 'touch';
    try { el.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    this.pointers.set(e.pointerId, id);
    this.set(id, true);
  }

  private up(e: PointerEvent, id: BtnId, _el: HTMLElement): void {
    this.pointers.delete(e.pointerId);
    // another finger may still hold the same button
    const still = [...this.pointers.values()].includes(id);
    this.set(id, still);
  }

  releaseAll(): void {
    this.pointers.clear();
    resetTouchState();
    this.buttons.forEach((el) => el.classList.remove('on'));
  }

  /** Called every frame by the game: show/hide the contextual ENTER button. */
  syncInteract(): void {
    const el = this.buttons.get('interact');
    if (!el) return;
    el.classList.toggle('hidden', !touchState.interactVisible);
    if (el.textContent !== touchState.interactLabel) el.textContent = touchState.interactLabel;
  }
}
