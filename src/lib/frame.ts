/**
 * Runs `run` at most once per animation frame, however often `schedule` is called.
 *
 * A request that is already waiting is left alone. (Cancelling and re-requesting on every
 * call looks equivalent but is not: something that calls every frame, like a moving map,
 * would keep pushing the run to "next frame" and it would never happen until the calls stop.)
 */
export function oncePerFrame(
  run: () => void,
  request: (callback: () => void) => number = (callback) => requestAnimationFrame(callback),
  cancel: (handle: number) => void = (handle) => cancelAnimationFrame(handle),
): { schedule: () => void; cancel: () => void } {
  let waiting: number | null = null;
  return {
    schedule() {
      if (waiting !== null) return;
      waiting = request(() => {
        waiting = null;
        run();
      });
    },
    cancel() {
      if (waiting !== null) cancel(waiting);
      waiting = null;
    },
  };
}
