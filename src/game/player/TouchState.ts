export type ControlScheme = 'gesture' | 'classic';

/**
 * Shared touch input state.
 *  - `left/right/jump/interact` are written by the optional Classic Touch Controls (DOM buttons).
 *  - `gesture` is written by the MobileGestureController (swipe / tap / multitouch).
 * InputController merges both with the keyboard into the single MoveInput the player physics consumes.
 */
export const touchState = {
  left: false,
  right: false,
  jump: false,
  interact: false,
  /** set by the game: whether the contextual interaction button should be shown (Classic Touch Controls only) */
  interactVisible: false,
  interactLabel: 'ENTER',
  /** the device is touch-capable (or forced with ?touch=1) */
  enabled: false,
  scheme: 'gesture' as ControlScheme,
  /** which device the player used last; decides whether the tunnel prompt says "Swipe down" or "Enter" */
  lastInput: 'keyboard' as 'keyboard' | 'touch',
  gesture: { left: false, right: false, jump: false, jumpSeq: 0, downSeq: 0 },
  /** installed by the gesture controller: refreshes `gesture` (jump-hold timers expire with time) */
  poll: null as (() => void) | null,
};

const resetHooks = new Set<() => void>();

/** Lets the gesture controller clear its pointers whenever the game asks for a global input reset. */
export function onTouchReset(fn: () => void): () => void {
  resetHooks.add(fn);
  return () => resetHooks.delete(fn);
}

export function resetTouchState(): void {
  touchState.left = touchState.right = touchState.jump = touchState.interact = false;
  resetHooks.forEach((fn) => fn());
}
