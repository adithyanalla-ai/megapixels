/**
 * Tiny first-visit hint for the gesture controls: three lines + small animated arrows, dismissible, and gone after
 * the first real gesture.  Pure DOM, `pointer-events: none` except for its close button, so it never blocks play.
 * `review()` shows the same hints on demand (from the pause menu).
 */
export class GestureTutorial {
  private el: HTMLElement | null = null;
  private fadeTimer: number | null = null;
  private mode: 'first' | 'review' | null = null;

  constructor(private host: HTMLElement, private onSeen: () => void) {}

  get visible(): boolean {
    return !!this.el;
  }

  /** The pause-menu review card is open (it covers menu items, so the Phaser menu must ignore input meanwhile). */
  get reviewOpen(): boolean {
    return this.mode === 'review' && !!this.el;
  }

  /** First-visit hint: fades after the first gesture; marks itself as seen. */
  showFirstRun(): void {
    if (this.el) return;
    this.build('first');
  }

  /** Pause-menu review: a centred card that closes on tap. */
  review(): void {
    this.remove();
    this.build('review');
  }

  /** Called on the player's first gesture. */
  notifyInteraction(): void {
    if (this.mode !== 'first' || !this.el || this.fadeTimer !== null) return;
    this.el.classList.add('fading');
    this.fadeTimer = window.setTimeout(() => this.dismiss(), 1400);
  }

  dismiss(): void {
    const wasFirst = this.mode === 'first';
    this.remove();
    if (wasFirst) this.onSeen();
  }

  dispose(): void {
    this.remove();
  }

  private remove(): void {
    if (this.fadeTimer !== null) window.clearTimeout(this.fadeTimer);
    this.fadeTimer = null;
    this.el?.remove();
    this.el = null;
    this.mode = null;
  }

  private build(mode: 'first' | 'review'): void {
    this.mode = mode;
    const el = document.createElement('div');
    el.className = `gesture-tutorial ${mode}`;
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', 'Gesture controls');
    el.dataset.gestureIgnore = '1';
    const rows: Array<[string, string, string]> = [
      ['arrows-h', '◀ ▶', 'Swipe left or right to move.'],
      ['arrows-up', '▲', 'Tap or swipe up to jump.'],
      ['arrows-down', '▼', 'Swipe down near entrances.'],
    ];
    for (const [cls, glyph, text] of rows) {
      const row = document.createElement('div');
      row.className = 'gt-row';
      const icon = document.createElement('span');
      icon.className = `gt-icon ${cls}`;
      icon.setAttribute('aria-hidden', 'true');
      icon.textContent = glyph;
      const label = document.createElement('span');
      label.textContent = text;
      row.append(icon, label);
      el.appendChild(row);
    }
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'gt-close';
    close.textContent = mode === 'review' ? 'Got it' : '✕';
    close.setAttribute('aria-label', 'Dismiss gesture help');
    close.dataset.gestureIgnore = '1';
    close.addEventListener('click', (e) => { e.stopPropagation(); this.dismiss(); });
    el.appendChild(close);
    if (mode === 'review') el.addEventListener('click', () => this.dismiss());
    this.host.appendChild(el);
    this.el = el;
  }
}
