import { beforeEach, describe, expect, it } from 'vitest';
import { GestureEngine } from '../../src/game/input/gestureEngine';

/** Drives the engine with a finger path sampled every 16 ms. */
function drag(e: GestureEngine, id: number, from: [number, number], to: [number, number], t0: number, ms: number, up = false) {
  const steps = Math.max(1, Math.round(ms / 16));
  for (let i = 1; i <= steps; i++) {
    e.pointerMove(id, from[0] + ((to[0] - from[0]) * i) / steps, from[1] + ((to[1] - from[1]) * i) / steps, t0 + (ms * i) / steps);
  }
  if (up) e.pointerUp(id, to[0], to[1], t0 + ms);
  return t0 + ms;
}

describe('GestureEngine', () => {
  let e: GestureEngine;
  beforeEach(() => { e = new GestureEngine(); });

  it('swipe right starts running right and holding keeps it going', () => {
    e.pointerDown(1, 200, 400, 0);
    drag(e, 1, [200, 400], [260, 402], 0, 120);
    expect(e.sample(130)).toMatchObject({ right: true, left: false });
    expect(e.sample(5000)).toMatchObject({ right: true }); // no repeated swipes needed
  });

  it('swipe left starts running left', () => {
    e.pointerDown(1, 200, 400, 0);
    drag(e, 1, [200, 400], [140, 400], 0, 120);
    expect(e.sample(130)).toMatchObject({ left: true, right: false });
  });

  it('ignores tiny accidental movement below the threshold', () => {
    e.pointerDown(1, 200, 400, 0);
    drag(e, 1, [200, 400], [212, 404], 0, 100);
    expect(e.sample(110)).toMatchObject({ left: false, right: false, jumpSeq: 0 });
  });

  it('releasing the finger releases the input (physics decelerates)', () => {
    e.pointerDown(1, 200, 400, 0);
    drag(e, 1, [200, 400], [280, 400], 0, 150, true);
    expect(e.sample(200)).toMatchObject({ left: false, right: false });
  });

  it('reversing beyond the dead zone flips direction; smaller wobble does not', () => {
    e.pointerDown(1, 200, 400, 0);
    let t = drag(e, 1, [200, 400], [300, 400], 0, 150);
    t = drag(e, 1, [300, 400], [290, 400], t, 50); // 10px wobble back
    expect(e.sample(t)).toMatchObject({ right: true });
    t = drag(e, 1, [290, 400], [270, 400], t, 80); // 30px from the extreme
    expect(e.sample(t)).toMatchObject({ left: true, right: false });
    t = drag(e, 1, [270, 400], [300, 400], t, 80);
    expect(e.sample(t)).toMatchObject({ right: true, left: false });
  });

  it('a quick tap is exactly one jump and never movement', () => {
    e.pointerDown(1, 200, 400, 1000);
    e.pointerUp(1, 202, 401, 1090);
    const s = e.sample(1100);
    expect(s).toMatchObject({ jumpSeq: 1, jumpHeld: true, left: false, right: false });
    expect(e.sample(1090 + 175).jumpHeld).toBe(false); // hold ends after the minimum window (160 ms)
    expect(e.sample(1090 + 150).jumpHeld).toBe(true);
  });

  it('tap length sets jump height: snappy tap = short hop, slightly longer tap = longer hold', () => {
    e.pointerDown(1, 200, 400, 0);
    e.pointerUp(1, 200, 400, 40);
    expect(e.sample(40 + 165).jumpHeld).toBe(false);
    e.pointerDown(2, 200, 400, 1000);
    e.pointerUp(2, 200, 400, 1150);
    expect(e.sample(1150 + 225).jumpHeld).toBe(true);
    expect(e.sample(1150 + 235).jumpHeld).toBe(false);
  });

  it('a slow press or a long press is not a tap', () => {
    e.pointerDown(1, 200, 400, 0);
    e.pointerUp(1, 200, 400, 450);
    expect(e.sample(500).jumpSeq).toBe(0);
  });

  it('an upward swipe is exactly one jump, held while the finger stays down (capped)', () => {
    e.pointerDown(1, 200, 500, 0);
    drag(e, 1, [200, 500], [203, 440], 0, 100);
    expect(e.sample(110)).toMatchObject({ jumpSeq: 1, jumpHeld: true, left: false, right: false });
    drag(e, 1, [203, 440], [203, 436], 110, 200); // finger rests
    expect(e.sample(300).jumpSeq).toBe(1);
    expect(e.sample(300).jumpHeld).toBe(true);
    expect(e.sample(100 + 360).jumpHeld).toBe(false); // max hold reached while still pressed
    e.pointerUp(1, 203, 436, 500);
    expect(e.sample(500).jumpSeq).toBe(1); // releasing after a swipe is not a tap
  });

  it('a flick-and-lift still holds the jump for the minimum window', () => {
    e.pointerDown(1, 200, 500, 0);
    drag(e, 1, [200, 500], [200, 460], 0, 60, true);
    expect(e.sample(80).jumpHeld).toBe(true);
    expect(e.sample(400).jumpHeld).toBe(false);
  });

  it('diagonal up-right runs right and jumps; up-left runs left and jumps', () => {
    e.pointerDown(1, 200, 500, 0);
    drag(e, 1, [200, 500], [250, 450], 0, 100);
    expect(e.sample(110)).toMatchObject({ right: true, jumpSeq: 1, jumpHeld: true });
    e.reset();
    e.pointerDown(2, 200, 500, 1000);
    drag(e, 2, [200, 500], [150, 450], 1000, 100);
    expect(e.sample(1110)).toMatchObject({ left: true, jumpSeq: 2, jumpHeld: true });
  });

  it('a horizontal run with mild upward drift does not jump', () => {
    e.pointerDown(1, 200, 500, 0);
    drag(e, 1, [200, 500], [330, 480], 0, 300);
    expect(e.sample(310)).toMatchObject({ right: true, jumpSeq: 0 });
  });

  it('the running finger can swipe up to jump without stopping, and jump again only after re-arming', () => {
    e.pointerDown(1, 200, 500, 0);
    let t = drag(e, 1, [200, 500], [300, 500], 0, 150);
    t = drag(e, 1, [300, 500], [305, 460], t, 80);
    expect(e.sample(t)).toMatchObject({ right: true, jumpSeq: 1 });
    t = drag(e, 1, [305, 460], [306, 440], t, 120); // keeps pushing up: still one jump
    expect(e.sample(t).jumpSeq).toBe(1);
    t = drag(e, 1, [306, 440], [306, 470], t, 100); // pulls back down (re-arm)
    t = drag(e, 1, [306, 470], [307, 430], t, 90); // second deliberate swipe
    expect(e.sample(t)).toMatchObject({ right: true, jumpSeq: 2 });
  });

  it('second finger tap jumps while the first keeps running; lifting it does not cancel movement', () => {
    e.pointerDown(1, 150, 500, 0);
    const t = drag(e, 1, [150, 500], [230, 500], 0, 120);
    e.pointerDown(2, 600, 480, t + 30);
    e.pointerUp(2, 601, 481, t + 90);
    expect(e.sample(t + 100)).toMatchObject({ right: true, jumpSeq: 1, jumpHeld: true });
    expect(e.sample(t + 400)).toMatchObject({ right: true, jumpHeld: false });
    expect(e.has(1)).toBe(true);
  });

  it('a second finger dragging sideways does not steal or change the movement', () => {
    e.pointerDown(1, 150, 500, 0);
    const t = drag(e, 1, [150, 500], [230, 500], 0, 120);
    e.pointerDown(2, 600, 480, t);
    drag(e, 2, [600, 480], [520, 480], t, 120);
    expect(e.sample(t + 130)).toMatchObject({ right: true, left: false });
  });

  it('when the movement finger lifts, movement stops even though a second finger is still down', () => {
    e.pointerDown(1, 150, 500, 0);
    let t = drag(e, 1, [150, 500], [230, 500], 0, 120);
    e.pointerDown(2, 600, 480, t);
    e.pointerUp(1, 230, 500, t + 10);
    t += 10;
    expect(e.sample(t)).toMatchObject({ left: false, right: false });
  });

  it('downward swipe produces exactly one down edge per gesture', () => {
    e.pointerDown(1, 200, 400, 0);
    drag(e, 1, [200, 400], [203, 460], 0, 100);
    expect(e.sample(110).downSeq).toBe(1);
    drag(e, 1, [203, 460], [203, 520], 110, 120); // keeps pushing down
    expect(e.sample(230).downSeq).toBe(1);
    expect(e.sample(230)).toMatchObject({ jumpSeq: 0, left: false, right: false });
  });

  it('a deliberate downward swipe (80 px in 60-260 ms, with event-timing jitter) always fires exactly once', () => {
    for (let ms = 60; ms <= 260; ms += 20) {
      for (const jitter of [0, 7, 19]) {
        const eng = new GestureEngine();
        eng.pointerDown(1, 200, 300, 0);
        const steps = 6;
        let t = 0;
        for (let i = 1; i <= steps; i++) {
          t += ms / steps + (i % 2 ? jitter : -jitter / 2);
          eng.pointerMove(1, 200 + i / 2, 300 + (80 * i) / steps, t);
        }
        eng.pointerUp(1, 203, 380, t + 5);
        expect(eng.sample(t + 10).downSeq, `${ms} ms / jitter ${jitter}`).toBe(1);
      }
    }
  });

  it('the same path dragged slowly (about half a second, ~80 ms between events) is a drag, not a swipe — by design', () => {
    // This is why the e2e tunnel swipe uses few, fast events: a real finger delivers events every ~8-16 ms.
    const eng = new GestureEngine();
    eng.pointerDown(1, 200, 300, 0);
    for (let i = 1; i <= 7; i++) eng.pointerMove(1, 200, 300 + (80 * i) / 7, i * 80);
    expect(eng.sample(600).downSeq).toBe(0);
  });

  it('a diagonal / sideways drag is not a down swipe', () => {
    e.pointerDown(1, 200, 400, 0);
    drag(e, 1, [200, 400], [290, 450], 0, 100);
    expect(e.sample(110).downSeq).toBe(0);
  });

  it('slow drift is not a swipe', () => {
    e.pointerDown(1, 200, 500, 0);
    drag(e, 1, [200, 500], [200, 440], 0, 1500);
    expect(e.sample(1510).jumpSeq).toBe(0);
  });

  it('pointercancel releases movement and is never a tap', () => {
    e.pointerDown(1, 200, 400, 0);
    drag(e, 1, [200, 400], [280, 400], 0, 100);
    e.pointerCancel(1);
    expect(e.sample(120)).toMatchObject({ left: false, right: false });
    e.pointerDown(2, 100, 100, 200);
    e.pointerCancel(2);
    expect(e.sample(250).jumpSeq).toBe(0);
  });

  it('reset clears every finger and held command; late events from old fingers are ignored', () => {
    e.pointerDown(1, 200, 400, 0);
    drag(e, 1, [200, 400], [280, 400], 0, 100);
    e.pointerDown(2, 500, 400, 120);
    e.reset();
    expect(e.activePointers).toBe(0);
    expect(e.sample(130)).toMatchObject({ left: false, right: false, jumpHeld: false });
    e.pointerUp(1, 280, 400, 150);
    e.pointerMove(2, 400, 400, 160);
    expect(e.sample(170)).toMatchObject({ left: false, right: false, jumpSeq: 0 });
  });

  it('threshold scale adapts to the screen size', () => {
    const big = new GestureEngine();
    big.setScale(1.5);
    big.pointerDown(1, 0, 0, 0);
    big.pointerMove(1, 28, 0, 50); // enough at 1x (20px) but not at 1.5x (30px)
    expect(big.sample(60).right).toBe(false);
    big.pointerMove(1, 34, 0, 80);
    expect(big.sample(90).right).toBe(true);
  });
});
