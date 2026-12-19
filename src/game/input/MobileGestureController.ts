import { onTouchReset, touchState } from '../player/TouchState';
import { DEFAULT_GESTURE_CONFIG, GestureEngine, type GestureConfig } from './gestureEngine';
import { LOGICAL_H, LOGICAL_W } from '../config/constants';

export interface GestureControllerOptions {
  /** the visible gameplay surface (pointer capture + touch-action live here only, not on the whole site) */
  surface: HTMLElement;
  /** the game canvas, used to find the HUD buttons and to scale thresholds */
  canvas: () => HTMLElement | null;
  /** true while the game is running and no pause / end-screen overlay is open */
  gate: () => boolean;
  config?: GestureConfig;
  /** fired on the first gesture of a run (move, jump or tunnel swipe); used to fade the tutorial */
  onInteraction?: () => void;
}

/** HUD button strip (pause + sound icons) in logical coordinates, padded a little for fat fingers. */
const HUD = { x: 420, y: 0, w: LOGICAL_W - 420, h: 30 };

/**
 * Connects Pointer Events on the gameplay surface to the pure GestureEngine and publishes the result into the same
 * input state the keyboard feeds (via `touchState.gesture` -> InputController).  It never touches the player.
 *
 * Only `pointerType` touch / pen drive gestures, so ordinary mouse movement on desktop does nothing.
 */
export class MobileGestureController {
  readonly engine: GestureEngine;
  private enabled = false;
  private disposed = false;
  private portrait = window.innerHeight > window.innerWidth;
  private unsubReset: (() => void) | null = null;
  private listeners: Array<() => void> = [];
  private seenInteraction = false;

  constructor(private o: GestureControllerOptions) {
    this.engine = new GestureEngine(o.config ?? DEFAULT_GESTURE_CONFIG);
    this.updateScale();
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  setEnabled(on: boolean): void {
    if (this.disposed || on === this.enabled) return;
    this.enabled = on;
    if (on) this.attach();
    else this.detach();
  }

  /** Clears every tracked finger and held command (pause, life lost, restart, tunnel, blur, orientation...). */
  reset(): void {
    this.engine.reset();
    this.publish();
  }

  dispose(): void {
    this.setEnabled(false);
    this.disposed = true;
  }

  // -------------------------------------------------------------------------------------- wiring
  private attach(): void {
    const s = this.o.surface;
    const on = <K extends keyof HTMLElementEventMap>(el: HTMLElement, type: K, fn: (e: HTMLElementEventMap[K]) => void, opts?: AddEventListenerOptions) => {
      el.addEventListener(type, fn as EventListener, opts);
      this.listeners.push(() => el.removeEventListener(type, fn as EventListener, opts));
    };
    const onWin = (type: string, fn: (e: Event) => void) => {
      window.addEventListener(type, fn);
      this.listeners.push(() => window.removeEventListener(type, fn));
    };

    // Apply touch-action / selection rules to the game surface only.
    s.classList.add('gesture-surface');
    this.listeners.push(() => s.classList.remove('gesture-surface'));

    on(s, 'pointerdown', (e) => this.onDown(e));
    on(s, 'pointermove', (e) => this.onMove(e));
    on(s, 'pointerup', (e) => this.onUp(e));
    on(s, 'pointercancel', (e) => this.onCancel(e));
    on(s, 'lostpointercapture', (e) => this.onCancel(e));
    on(s, 'contextmenu', (e) => e.preventDefault());
    // belt and braces against scroll / pull-to-refresh / iOS pinch if touch-action is ignored
    on(s, 'touchmove', (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
    const gs = (e: Event) => e.preventDefault();
    s.addEventListener('gesturestart', gs);
    this.listeners.push(() => s.removeEventListener('gesturestart', gs));

    onWin('blur', () => this.reset());
    onWin('pagehide', () => this.reset());
    onWin('orientationchange', () => this.onOrientation());
    onWin('resize', () => {
      this.updateScale();
      const portrait = window.innerHeight > window.innerWidth;
      if (portrait !== this.portrait) this.onOrientation();
    });
    const vis = () => { if (document.hidden) this.reset(); };
    document.addEventListener('visibilitychange', vis);
    this.listeners.push(() => document.removeEventListener('visibilitychange', vis));
    const so = window.screen?.orientation;
    if (so) {
      const h = () => this.onOrientation();
      so.addEventListener('change', h);
      this.listeners.push(() => so.removeEventListener('change', h));
    }

    this.unsubReset = onTouchReset(() => this.reset());
    touchState.poll = () => this.publish();
    this.listeners.push(() => { if (touchState.poll) touchState.poll = null; });
    this.updateScale();
  }

  private detach(): void {
    this.listeners.forEach((f) => f());
    this.listeners = [];
    this.unsubReset?.();
    this.unsubReset = null;
    this.engine.reset();
    touchState.gesture = { left: false, right: false, jump: false, jumpSeq: touchState.gesture.jumpSeq, downSeq: touchState.gesture.downSeq };
  }

  private onOrientation(): void {
    this.portrait = window.innerHeight > window.innerWidth;
    this.updateScale();
    this.reset();
  }

  private updateScale(): void {
    const short = Math.min(window.innerWidth, window.innerHeight);
    this.engine.setScale(short / 390);
  }

  // ---------------------------------------------------------------------------------- pointer events
  private isGesturePointer(e: PointerEvent): boolean {
    return e.pointerType === 'touch' || e.pointerType === 'pen';
  }

  private inHud(x: number, y: number): boolean {
    const c = this.o.canvas();
    if (!c) return false;
    const r = c.getBoundingClientRect();
    if (r.width <= 0) return false;
    const sx = r.width / LOGICAL_W;
    const sy = r.height / LOGICAL_H;
    return x >= r.left + HUD.x * sx && x <= r.right && y >= r.top && y <= r.top + HUD.h * sy;
  }

  private onDown(e: PointerEvent): void {
    if (!this.isGesturePointer(e)) return;
    touchState.lastInput = 'touch';
    const target = e.target as Element | null;
    if (target?.closest('[data-gesture-ignore]')) return;
    if (!this.o.gate()) return;
    if (this.inHud(e.clientX, e.clientY)) return; // pause / sound icons belong to Phaser, never to gameplay
    try { this.o.surface.setPointerCapture(e.pointerId); } catch { /* synthetic pointers cannot be captured */ }
    this.engine.pointerDown(e.pointerId, e.clientX, e.clientY, performance.now());
    this.publish();
  }

  private onMove(e: PointerEvent): void {
    if (!this.engine.has(e.pointerId)) return;
    if (!this.o.gate()) return this.reset();
    this.engine.pointerMove(e.pointerId, e.clientX, e.clientY, performance.now());
    this.publish();
  }

  private onUp(e: PointerEvent): void {
    if (!this.engine.has(e.pointerId)) return;
    this.engine.pointerUp(e.pointerId, e.clientX, e.clientY, performance.now());
    this.release(e.pointerId);
    this.publish();
  }

  private onCancel(e: PointerEvent): void {
    if (!this.engine.has(e.pointerId)) return;
    this.engine.pointerCancel(e.pointerId);
    this.release(e.pointerId);
    this.publish();
  }

  private release(id: number): void {
    try { if (this.o.surface.hasPointerCapture(id)) this.o.surface.releasePointerCapture(id); } catch { /* ignore */ }
  }

  /** Copies the engine output into the shared input state. */
  private publish(): void {
    const out = this.engine.sample(performance.now());
    const g = touchState.gesture;
    if (!this.seenInteraction && (out.left || out.right || out.jumpSeq !== g.jumpSeq || out.downSeq !== g.downSeq)) {
      this.seenInteraction = true;
      this.o.onInteraction?.();
    }
    touchState.gesture = { left: out.left, right: out.right, jump: out.jumpHeld, jumpSeq: out.jumpSeq, downSeq: out.downSeq };
  }

  /** Lets a new run show the first-gesture hint again if it has not been dismissed. */
  rearmInteractionHint(): void {
    this.seenInteraction = false;
  }
}
