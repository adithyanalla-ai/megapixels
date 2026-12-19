/** Touch-capable device (or forced with ?touch=1 / disabled with ?touch=0 for testing). */
export function detectTouchDevice(): boolean {
  const q = new URLSearchParams(location.search);
  if (q.get('touch') === '1') return true;
  if (q.get('touch') === '0') return false;
  return (navigator.maxTouchPoints ?? 0) > 0 && window.matchMedia('(pointer: coarse)').matches;
}
