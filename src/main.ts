import './style.css';
import { createGame } from './game/config/gameConfig';
import { installLayout } from './game/layout/layout';
import { TouchControls } from './game/ui/TouchControls';
import { audio } from './game/services';

const app = document.getElementById('app')!;
const parent = document.getElementById('game-parent')!;
const layer = document.getElementById('touch-layer')!;

const touch = new TouchControls(layer, app);
touch.enable(TouchControls.detect());

const game = createGame('game-parent');
let relayout: () => void = () => undefined;
relayout = installLayout(app, parent, () => game.scale.refresh());

// Audio can only start after a user gesture (browser autoplay rules). Any first interaction unlocks it.
const unlockOnce = () => audio.unlock();
['pointerdown', 'keydown', 'touchstart'].forEach((ev) => window.addEventListener(ev, unlockOnce, { passive: true }));

// Expose helpers to the scenes without importing the DOM everywhere.
(game as unknown as { touch: TouchControls; relayout: () => void }).touch = touch;
(game as unknown as { relayout: () => void }).relayout = relayout;

// Debug / test hook (always on for dev builds, opt-in with ?debug=1 on production builds).
if (import.meta.env.DEV || new URLSearchParams(location.search).get('debug') === '1') {
  (window as unknown as Record<string, unknown>).__MEGAPIXELS__ = { game, audio, touch };
}

// Global shortcuts that work in every scene: M = mute, F = fullscreen.
window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (e.key === 'm' || e.key === 'M') audio.toggleMute();
  if (e.key === 'f' || e.key === 'F') {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void app.requestFullscreen?.().catch(() => undefined);
  }
});
document.addEventListener('fullscreenchange', () => relayout());
