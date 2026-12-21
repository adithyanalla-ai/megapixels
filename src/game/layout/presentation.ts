/**
 * Presentation helpers: native fullscreen + landscape orientation lock where the browser supports them, and a
 * CSS-only "turn your phone" hint where it does not (iOS Safari on iPhone has neither API; orientation-locked
 * devices refuse `screen.orientation.lock`).  Nothing here touches gameplay state or input.
 */

/** Pure rule: show the rotate hint on a touch device that is held in portrait and is not (successfully) landscape-locked. */
export function needsRotateHint(o: { touch: boolean; portrait: boolean; locked: boolean; dismissed: boolean }): boolean {
  return o.touch && o.portrait && !o.locked && !o.dismissed;
}

type LockableOrientation = ScreenOrientation & { lock?: (o: string) => Promise<void> };

export interface Presentation { enterFullscreen: () => Promise<void>; toggleFullscreen: () => void; dispose: () => void; state: () => { fullscreen: boolean; locked: boolean; hint: boolean } }

export function installPresentation(app: HTMLElement, touch: boolean, relayout: () => void): Presentation {
  let locked = false;
  let dismissed = false;
  let armed = touch;

  const hint = document.createElement('div');
  hint.className = 'rotate-hint';
  hint.setAttribute('role', 'status');
  hint.textContent = 'Turn your phone sideways for a bigger view';
  hint.hidden = true;
  app.appendChild(hint);

  const refresh = () => {
    const portrait = window.innerHeight > window.innerWidth;
    hint.hidden = !needsRotateHint({ touch, portrait, locked, dismissed });
    if (!portrait) dismissed = false; // a later return to portrait may show it again
  };

  const tryLock = async () => {
    const o = screen.orientation as LockableOrientation | undefined;
    if (!o?.lock) return;
    try { await o.lock('landscape'); locked = true; } catch { locked = false; }
  };

  const enterFullscreen = async () => {
    if (document.fullscreenElement) return;
    try {
      await app.requestFullscreen?.({ navigationUI: 'hide' });
    } catch { /* unsupported or refused (e.g. iPhone Safari): the CSS hint remains */ }
    await tryLock();
    relayout();
    refresh();
  };

  const toggleFullscreen = () => {
    if (document.fullscreenElement) { void document.exitFullscreen(); (screen.orientation as LockableOrientation | undefined)?.unlock?.(); locked = false; }
    else void enterFullscreen();
  };

  // Browsers only allow fullscreen / orientation lock from a user gesture: use the first real touch release, once.
  const onFirstTouch = (e: PointerEvent) => {
    if (!armed || e.pointerType === 'mouse') return;
    armed = false;
    void enterFullscreen();
  };
  window.addEventListener('pointerup', onFirstTouch, { passive: true });
  hint.addEventListener('pointerdown', () => { dismissed = true; hint.hidden = true; });
  window.addEventListener('resize', refresh);
  window.addEventListener('orientationchange', refresh);
  document.addEventListener('fullscreenchange', refresh);
  refresh();

  return {
    enterFullscreen,
    toggleFullscreen,
    dispose: () => {
      window.removeEventListener('pointerup', onFirstTouch);
      window.removeEventListener('resize', refresh);
      window.removeEventListener('orientationchange', refresh);
      document.removeEventListener('fullscreenchange', refresh);
      hint.remove();
    },
    state: () => ({ fullscreen: !!document.fullscreenElement, locked, hint: !hint.hidden }),
  };
}
