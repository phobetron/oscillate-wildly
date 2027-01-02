import type { AnimationController, MotionSample, MotionSource, PlaybackOptions, SampleOf, Timing } from '../core/types';

const STEP_SECONDS = 1 / 120;
const MAX_DELTA_SECONDS = 0.05;
const MAX_STEPS_PER_FRAME = 6;

export interface PlaybackConfig<S extends MotionSample> extends PlaybackOptions {
  readonly source: MotionSource<S>;
  readonly target?: object;
  readonly resizeTarget?: object;
  readonly intersectionTarget?: object;
  readonly measure?: () => boolean;
  readonly offscreen?: boolean;
  readonly onReset?: () => void;
  readonly onDispose?: () => void;
  readonly observeAvailability?: (callback: (available: boolean) => void) => () => void;
  readonly render: (sample: S, timing: Timing, previous: S, alpha: number,
    advance?: () => { sample: S; elapsedSeconds: number }) => void;
}

interface ActiveController {
  tick(timestamp: number): void;
  canRun(): boolean;
  fault(): void;
}

const targets = new WeakSet<object>();
const statefulSources = new WeakSet<object>();
const scheduled = new Set<ActiveController>();
let frameHandle: number | undefined;

const schedule = (): void => {
  if (frameHandle !== undefined || !scheduled.size) return;
  if (!globalThis.requestAnimationFrame) throw new Error('Playback requires requestAnimationFrame');
  frameHandle = globalThis.requestAnimationFrame((timestamp) => {
    frameHandle = undefined;
    let firstError: unknown;
    let hasError = false;
    for (const controller of [...scheduled]) {
      if (!controller.canRun()) continue;
      try {
        controller.tick(timestamp);
      } catch (error) {
        // A custom renderer or motion source must not stall every other controller.
        try {
          controller.fault();
        } catch {
          // The triggering error is more useful than an error from best-effort teardown.
        }
        if (!hasError) {
          firstError = error;
          hasError = true;
        }
      }
    }
    schedule();
    if (hasError) throw firstError;
  });
};

// Renderers may add availability and sizing gates to the shared playback clock.
export function createPlayback<S extends MotionSample>(options: PlaybackConfig<S>) {
  const { fps } = options;
  if (fps !== undefined && (!Number.isFinite(fps) || fps <= 0)) {
    throw new RangeError('fps must be a finite positive number');
  }
  if (options.target && targets.has(options.target)) throw new Error('An animation controller already owns this target');
  if (options.source.kind === 'stateful' && statefulSources.has(options.source)) {
    throw new Error('A stateful motion source can only be used by one animation controller at a time');
  }

  const source = options.source;
  const offscreen = options.offscreen ?? false;
  const resizeTarget = options.resizeTarget ?? options.target;
  const intersectionTarget = options.intersectionTarget ?? options.target;
  let disposed = false;
  let manuallyPaused = options.autoplay === false;
  const document = globalThis.document;
  const media = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  let documentVisible = !document?.hidden;
  let intersecting = true;
  let reducedMotion = media?.matches ?? false;
  let available = true;
  let hasViewport = false;
  let lastTimestamp: number | undefined;
  let elapsedSeconds = 0;
  let lastRenderTime = 0;
  let activeSeconds = 0;
  let frameNumber = 0;
  let accumulator = 0;
  let current!: S;
  let previous!: S;
  let resizeObserver: ResizeObserver | undefined;
  let intersectionObserver: IntersectionObserver | undefined;
  let stopForAvailability: (() => void) | undefined;

  const running = (): boolean => !disposed && available && hasViewport && !manuallyPaused && documentVisible && (!offscreen || intersecting) && !reducedMotion;

  // The last presentation remains stable across resize and camera changes,
  // even when the simulation has stepped ahead between rate-limited frames.
  let presented: S;
  let prior: S;
  let alpha = 0;
  const capture = (): void => {
    presented = current;
    prior = previous;
    alpha = accumulator / STEP_SECONDS;
  };

  const redraw = (): boolean => {
    hasViewport = options.measure?.() ?? true;
    if (!hasViewport || !available) {
      lastTimestamp = undefined;
      return false;
    }
    let steps = 0;
    const advance = () => {
      elapsedSeconds = ++steps * STEP_SECONDS;
      lastRenderTime = elapsedSeconds;
      if (source.kind === 'analytic') {
        current = source.sample(elapsedSeconds);
      } else {
        source.step(STEP_SECONDS);
        current = source.snapshot();
      }
      previous = current;
      capture();
      return { sample: current, elapsedSeconds };
    };
    options.render(presented, { elapsedSeconds: lastRenderTime, deltaSeconds: 0 }, prior, alpha, advance);
    return true;
  };

  const addToScheduler = (): void => {
    if (!running()) return;
    scheduled.add(active);
    schedule();
  };

  const removeFromScheduler = (): void => {
    scheduled.delete(active);
    if (!scheduled.size && frameHandle !== undefined) {
      globalThis.cancelAnimationFrame?.(frameHandle);
      frameHandle = undefined;
    }
  };

  const updateScheduling = () => {
    lastTimestamp = undefined;
    if (running()) addToScheduler(); else removeFromScheduler();
  };
  const onVisibilityChange = () => {
    documentVisible = !document.hidden;
    updateScheduling();
  };
  const onMotionChange = () => {
    reducedMotion = media.matches;
    updateScheduling();
  };

  const release = (): void => {
    removeFromScheduler();
    document?.removeEventListener('visibilitychange', onVisibilityChange);
    media?.removeEventListener('change', onMotionChange);
    resizeObserver?.disconnect();
    intersectionObserver?.disconnect();
    stopForAvailability?.();
    if (options.target) targets.delete(options.target);
    if (source.kind === 'stateful') statefulSources.delete(source);
  };

  const disposeController = (): void => {
    if (disposed) return;
    disposed = true;
    release();
    options.onDispose?.();
  };

  const active: ActiveController = {
    canRun: running,
    fault: disposeController,
    tick(timestamp) {
      // Size gates the clock even on skipped frames. A platform may have no
      // ResizeObserver, or its notification may still be pending.
      if (options.measure && !options.measure()) {
        hasViewport = false;
        lastTimestamp = undefined;
        removeFromScheduler();
        return;
      }
      if (lastTimestamp === undefined) {
        lastTimestamp = timestamp;
        return;
      }
      const interval = Math.max(0, (timestamp - lastTimestamp) / 1000);
      const delta = Math.min(MAX_DELTA_SECONDS, interval);
      lastTimestamp = timestamp;
      // Rate-limit against active browser time, independently of the simulation
      // stall cap. Advance to the current slot without replaying missed frames.
      activeSeconds += interval;
      const slot = fps === undefined ? 0 : Math.floor(activeSeconds * fps + 1e-9);
      const due = fps === undefined || slot > frameNumber;
      elapsedSeconds += delta;
      if (source.kind === 'stateful') {
        accumulator += delta;
        let steps = 0;
        while (accumulator >= STEP_SECONDS && steps < MAX_STEPS_PER_FRAME) {
          previous = current;
          source.step(STEP_SECONDS);
          current = source.snapshot();
          accumulator -= STEP_SECONDS;
          steps += 1;
        }
        if (steps === MAX_STEPS_PER_FRAME) accumulator = Math.min(accumulator, STEP_SECONDS);
      }
      if (!due) return;
      if (source.kind === 'analytic') current = source.sample(elapsedSeconds);
      const deltaSeconds = elapsedSeconds - lastRenderTime;
      lastRenderTime = elapsedSeconds;
      frameNumber = slot;
      capture();
      options.render(current, { elapsedSeconds, deltaSeconds }, previous, alpha);
    },
  };

  try {
    if (options.target) targets.add(options.target);
    if (source.kind === 'stateful') statefulSources.add(source);
    current = source.kind === 'stateful' ? source.snapshot() : source.sample(0);
    previous = current;
    capture();
    document?.addEventListener('visibilitychange', onVisibilityChange);
    media?.addEventListener('change', onMotionChange);
    if (resizeTarget && globalThis.ResizeObserver) {
      resizeObserver = new ResizeObserver(() => {
        if (redraw()) addToScheduler(); else removeFromScheduler();
      });
      resizeObserver.observe(resizeTarget as Element);
    }
    if (offscreen && intersectionTarget && globalThis.IntersectionObserver) {
      intersectionObserver = new IntersectionObserver(entries => {
        intersecting = entries.some(entry => entry.isIntersecting);
        updateScheduling();
      });
      intersectionObserver.observe(intersectionTarget as Element);
    }
    stopForAvailability = options.observeAvailability?.((nextAvailable) => {
      if (disposed) return;
      // An available renderer may request another still-frame redraw (for
      // example a bitmap resize). Only a real suspension resets motion time.
      if (nextAvailable !== available || !hasViewport) lastTimestamp = undefined;
      available = nextAvailable;
      if (available) {
        if (redraw()) addToScheduler(); else removeFromScheduler();
      } else {
        removeFromScheduler();
      }
    });

    // Every controller exposes a deterministic still frame before autoplay begins.
    redraw();
    addToScheduler();
  } catch (error) {
    release();
    throw error;
  }

  return {
    pause() {
      if (disposed || manuallyPaused) return;
      manuallyPaused = true;
      lastTimestamp = undefined;
      removeFromScheduler();
    },
    resume() {
      if (disposed || !manuallyPaused) return;
      manuallyPaused = false;
      lastTimestamp = undefined;
      addToScheduler();
    },
    reset() {
      if (disposed) return;
      if (source.kind === 'stateful') source.reset();
      elapsedSeconds = 0;
      lastRenderTime = 0;
      activeSeconds = 0;
      frameNumber = 0;
      accumulator = 0;
      current = source.kind === 'stateful' ? source.snapshot() : source.sample(0);
      previous = current;
      capture();
      lastTimestamp = undefined;
      options.onReset?.();
      redraw();
    },
    redraw,
    dispose: disposeController,
    isPaused: () => !available || manuallyPaused || !hasViewport || !documentVisible || (offscreen && !intersecting) || reducedMotion,
  };
}

/** Run a motion without an element, viewport, or rendering adapter. */
export function animate<S extends MotionSample, M extends MotionSource<S> = MotionSource<S>>(
  motion: M,
  onFrame: (sample: SampleOf<M>, timing: Timing) => void,
  options?: PlaybackOptions,
): AnimationController;
export function animate<S extends MotionSample>(
  motion: MotionSource<S>,
  onFrame: (sample: S, timing: Timing) => void,
  options: PlaybackOptions = {},
): AnimationController {
  const { redraw, ...controller } = createPlayback({
    source: motion, autoplay: options.autoplay, fps: options.fps,
    render: (sample, timing) => onFrame(sample, timing),
  });
  return controller;
}
