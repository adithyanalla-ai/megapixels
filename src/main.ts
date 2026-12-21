import './style.css';
import { createGame } from './game/config/gameConfig';
import { installLayout } from './game/layout/layout';
import { TouchControls } from './game/ui/TouchControls';
import { GestureTutorial } from './game/ui/GestureTutorial';
import { MobileGestureController } from './game/input/MobileGestureController';
import { detectTouchDevice } from './game/input/device';
import { inputHub } from './game/input/hub';
import { touchState, type ControlScheme } from './game/player/TouchState';
import type { UIScene } from './game/scenes/UIScene';
import { audio, persistence } from './game/services';
import { installPresentation } from './game/layout/presentation';

const app = document.getElementById('app')!;
const stage = document.getElementById('stage')!;
const parent = document.getElementById('game-parent')!;

const touchDevice = detectTouchDevice();
touchState.enabled = touchDevice;
touchState.lastInput = touchDevice ? 'touch' : 'keyboard';
touchState.scheme = persistence.loadControls().scheme;

const game = createGame('game-parent');
const relayout = installLayout(app, parent, () => game.scale.refresh());
const presentation = installPresentation(app, touchDevice, relayout);

// ---------------------------------------------------------------------------------- touch controls
// Default: swipe / tap gestures on the gameplay surface.  The old buttons only exist when the player picks
// "Classic Touch Controls" in the pause menu.
const uiScene = () => game.scene.getScene('UI') as UIScene | undefined;
const tutorial = new GestureTutorial(stage, () => persistence.saveControls({ gestureTutorialSeen: true }));
const gestures = new MobileGestureController({
  surface: stage,
  canvas: () => parent.querySelector('canvas'),
  gate: () => game.scene.isActive('Game') && !game.scene.isPaused('Game') && !(uiScene()?.hasOverlay() ?? false),
  onInteraction: () => tutorial.notifyInteraction(),
});
let classic: TouchControls | null = null;

function applyScheme(): void {
  const scheme = touchState.scheme;
  if (scheme === 'classic' && touchDevice) {
    classic ??= new TouchControls(stage, app);
    classic.enable(true);
    (game as unknown as { touch?: TouchControls }).touch = classic;
  } else {
    classic?.dispose();
    classic = null;
    (game as unknown as { touch?: TouchControls }).touch = undefined;
    app.classList.remove('touch');
  }
  gestures.setEnabled(scheme === 'gesture');
  if (scheme !== 'gesture') tutorial.dispose();
  relayout();
}

inputHub.gestures = gestures;
inputHub.touchRelevant = () => touchDevice || touchState.lastInput === 'touch';
inputHub.getScheme = () => touchState.scheme;
inputHub.setScheme = (s: ControlScheme) => {
  touchState.scheme = s;
  persistence.saveControls({ scheme: s });
  gestures.reset();
  applyScheme();
};
inputHub.onGameStart = () => {
  gestures.reset();
  gestures.rearmInteractionHint();
  if (touchState.scheme === 'gesture' && inputHub.touchRelevant() && !persistence.loadControls().gestureTutorialSeen) tutorial.showFirstRun();
};
inputHub.showHelp = () => tutorial.review();
inputHub.helpOpen = () => tutorial.reviewOpen;
inputHub.closeHelp = () => tutorial.dismiss();
applyScheme();

// Track the device used last so the tunnel prompt says "Swipe down" for touch and "Enter" for the keyboard.
window.addEventListener('keydown', () => { touchState.lastInput = 'keyboard'; }, { passive: true });

// Audio can only start after a user gesture (browser autoplay rules). Any first interaction unlocks it.
const unlockOnce = () => audio.unlock();
['pointerdown', 'keydown', 'touchstart'].forEach((ev) => window.addEventListener(ev, unlockOnce, { passive: true }));

(game as unknown as { relayout: () => void }).relayout = relayout;

// Debug / test hook (always on for dev builds, opt-in with ?debug=1 on production builds).
if (import.meta.env.DEV || new URLSearchParams(location.search).get('debug') === '1') {
  (window as unknown as Record<string, unknown>).__MEGAPIXELS__ = { game, audio, presentation, gestures, tutorial, hub: inputHub, get touch() { return classic; } };
}

// Global shortcuts that work in every scene: M = mute, F = fullscreen.
window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (e.key === 'm' || e.key === 'M') audio.toggleMute();
  if (e.key === 'f' || e.key === 'F') {
    presentation.toggleFullscreen();
  }
});
document.addEventListener('fullscreenchange', () => relayout());

// Route closed / hot reload: release every listener and held input so nothing leaks or sticks.
const teardown = () => {
  presentation.dispose();
  gestures.dispose();
  classic?.dispose();
  tutorial.dispose();
};
window.addEventListener('pagehide', (e) => { if (!e.persisted) teardown(); });
import.meta.hot?.dispose(teardown);
