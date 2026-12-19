/** Shared, DOM-driven touch input state (written by ui/TouchControls, read by InputController). */
export const touchState = {
  left: false,
  right: false,
  jump: false,
  interact: false,
  /** set by the game: whether the contextual interaction button should be shown */
  interactVisible: false,
  interactLabel: 'ENTER',
  enabled: false,
};

export function resetTouchState(): void {
  touchState.left = touchState.right = touchState.jump = touchState.interact = false;
}
