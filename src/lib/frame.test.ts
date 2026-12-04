import { describe, expect, it, vi } from 'vitest';
import { oncePerFrame } from './frame';

/** A stand-in for requestAnimationFrame that runs callbacks when told to. */
function fakeFrames() {
  let next = 1;
  const queue = new Map<number, () => void>();
  return {
    request: (callback: () => void) => {
      queue.set(next, callback);
      return next++;
    },
    cancel: (handle: number) => void queue.delete(handle),
    /** Runs everything that was waiting when the frame began, as a browser does. */
    frame: () => {
      const due = [...queue.values()];
      queue.clear();
      due.forEach((callback) => callback());
    },
    waiting: () => queue.size,
  };
}

describe('oncePerFrame', () => {
  it('runs once for many calls in the same frame', () => {
    const frames = fakeFrames();
    const run = vi.fn();
    const throttle = oncePerFrame(run, frames.request, frames.cancel);
    throttle.schedule();
    throttle.schedule();
    throttle.schedule();
    expect(frames.waiting()).toBe(1);
    frames.frame();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('keeps running every frame while something calls it every frame', () => {
    // The moving-map case: the map reports a move at the start of each frame, before
    // the waiting run. The run must still happen in that frame, not be pushed back forever.
    const frames = fakeFrames();
    const run = vi.fn();
    const throttle = oncePerFrame(run, frames.request, frames.cancel);
    throttle.schedule();
    for (let i = 0; i < 5; i++) {
      throttle.schedule(); // the map moves again
      frames.frame();
    }
    expect(run).toHaveBeenCalledTimes(5);
  });

  it('can be cancelled, and scheduled again afterwards', () => {
    const frames = fakeFrames();
    const run = vi.fn();
    const throttle = oncePerFrame(run, frames.request, frames.cancel);
    throttle.schedule();
    throttle.cancel();
    frames.frame();
    expect(run).not.toHaveBeenCalled();
    throttle.schedule();
    frames.frame();
    expect(run).toHaveBeenCalledTimes(1);
  });
});
