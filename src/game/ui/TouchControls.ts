import { resetTouchState, touchState } from '../player/TouchState';

type BtnId = 'left' | 'right' | 'jump' | 'interact';

/**
 * DOM overlay controls (multitouch safe: each button owns its own pointer).  All state is cleared on blur,
 * visibility change, pointer cancel and lost capture so inputs can never get stuck.
 */
export class TouchControls {
  private buttons = new Map<BtnId, HTMLElement>();
  private pointers = new Map<number, BtnId>();

  constructor(layer: HTMLElement, private app: HTMLElement) {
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
    window.addEventListener('blur', () => this.releaseAll());
    document.addEventListener('visibilitychange', () => document.hidden && this.releaseAll());
    window.addEventListener('pagehide', () => this.releaseAll());
  }

  /** Show controls on touch-capable devices (or forced with ?touch=1 for testing). */
  static detect(): boolean {
    const q = new URLSearchParams(location.search);
    if (q.get('touch') === '1') return true;
    if (q.get('touch') === '0') return false;
    return (navigator.maxTouchPoints ?? 0) > 0 && window.matchMedia('(pointer: coarse)').matches;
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
