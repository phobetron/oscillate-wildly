import { afterEach, rstest } from '@rstest/core';

afterEach(() => { rstest.unstubAllGlobals(); });

/** Drive the browser's frame queue synchronously, with no wall-clock waits. */
export function mockClock() {
  let requests = 0;
  const callbacks = new Map<number, FrameRequestCallback>();
  rstest.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    callbacks.set(++requests, callback);
    return requests;
  });
  rstest.stubGlobal('cancelAnimationFrame', (id: number) => callbacks.delete(id));
  return {
    callbacks,
    get requests() { return requests; },
    fire(time: number) {
      const pending = [...callbacks.values()];
      callbacks.clear();
      for (const callback of pending) callback(time);
    },
  };
}

/** Browser events for lifecycle tests. Only the APIs used by playback are installed. */
export function mockBrowser() {
  const clock = mockClock();
  const document = Object.assign(new EventTarget(), { hidden: false });
  const media = Object.assign(new EventTarget(), { matches: false });
  const resizeCallbacks = new Map<object, () => void>();
  let intersect: ((visible: boolean) => void) | undefined;

  rstest.stubGlobal('document', document);
  rstest.stubGlobal('matchMedia', () => media);
  rstest.stubGlobal('ResizeObserver', class {
    constructor(private callback: () => void) {}
    private target!: object;
    observe(target: object) {
      this.target = target;
      resizeCallbacks.set(target, this.callback);
    }
    disconnect() { resizeCallbacks.delete(this.target); }
  });
  rstest.stubGlobal('IntersectionObserver', class {
    constructor(private callback: (entries: { isIntersecting: boolean }[]) => void) {}
    observe() {
      intersect = visible => this.callback([{ isIntersecting: visible }]);
    }
    disconnect() { intersect = undefined; }
  });
  return Object.assign(clock, {
    resizeCallbacks,
    setVisible(value: boolean) {
      document.hidden = !value;
      document.dispatchEvent(new Event('visibilitychange'));
    },
    setReducedMotion(value: boolean) {
      media.matches = value;
      media.dispatchEvent(new Event('change'));
    },
    setIntersecting(value: boolean) { intersect?.(value); },
  });
}
