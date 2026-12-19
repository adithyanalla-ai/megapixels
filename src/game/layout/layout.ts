import { LOGICAL_H, LOGICAL_W } from '../config/constants';

export interface FitResult { width: number; height: number; scale: number; portrait: boolean; integer: boolean }

/**
 * Pure sizing rule: use the largest integer multiple of the 480x270 logical screen when it wastes less than ~17%
 * of the available space, otherwise fall back to a fractional (still nearest-neighbour) scale.
 * `reserve` is vertical space kept free for on-screen controls in portrait.
 */
export function computeFit(availW: number, availH: number, reserveH = 0): FitResult {
  const h = Math.max(1, availH - reserveH);
  const s = Math.min(availW / LOGICAL_W, h / LOGICAL_H);
  const k = Math.floor(s);
  const integer = k >= 1 && s / k < 1.2;
  const scale = integer ? k : Math.max(0.25, s);
  return { width: Math.floor(LOGICAL_W * scale), height: Math.floor(LOGICAL_H * scale), scale, portrait: availH > availW, integer };
}

/** Applies the fit to the DOM. Called on resize/orientation change; never touches the running game state. */
export function installLayout(app: HTMLElement, parent: HTMLElement, onResize: () => void): () => void {
  const apply = () => {
    // Measure the stage (the app minus device safe-area insets), not the window, so the canvas and its HUD never
    // slide under a notch or home indicator.
    const stage = parent.parentElement ?? app;
    const w = stage.clientWidth || window.innerWidth;
    const h = stage.clientHeight || window.innerHeight;
    const portrait = window.innerHeight > window.innerWidth;
    // Only the optional Classic Touch Controls need room for buttons; the default gesture scheme uses the full screen.
    const classic = app.classList.contains('touch');
    const reserve = classic && portrait ? Math.min(250, h * 0.36) : 0;
    const fit = computeFit(w, h, reserve);
    app.classList.toggle('portrait', portrait);
    app.classList.toggle('landscape', !portrait);
    parent.style.width = `${fit.width}px`;
    parent.style.height = `${fit.height}px`;
    onResize();
  };
  window.addEventListener('resize', apply);
  window.addEventListener('orientationchange', apply);
  window.visualViewport?.addEventListener('resize', apply);
  apply();
  return apply;
}
