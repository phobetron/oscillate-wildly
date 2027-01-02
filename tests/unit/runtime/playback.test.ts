import { mockClock } from '../support/browser';
import { describe, expect, it } from '@rstest/core';
import {
  animate, createEllipseMotion, createHelixMotion, createLorenzMotion,
  type AnalyticMotion, type AnalyticSample, type Frame, type HelixSample, type MotionSource, type Timing,
} from '../../../src';
import { createController } from '../../../src/runtime';
import { createPlayback } from '../../../src/runtime/playback';

describe('renderer-independent playback', () => {
  it('passes an unprojected, precisely typed sample at start and reset without browser services', () => {
    const helix = createHelixMotion({ phase: 0.25, radius: 2, length: 8 });
    const frames: Timing[] = [];
    const controller = animate(helix, (sample, timing) => {
      expect(sample.z).toBe(2);
      expect(sample.angleRadians).toBeCloseTo(2 * Math.PI);
      expect(sample).toEqual(helix.sample(0));
      expect(sample).not.toHaveProperty('pose');
      expect(sample).not.toHaveProperty('state');
      frames.push(timing);
    }, { autoplay: false });
    expect(controller.isPaused()).toBe(true);
    expect(controller).not.toHaveProperty('setFraming');
    controller.reset();
    controller.dispose();
    controller.reset();
    expect(frames).toEqual([{ elapsedSeconds: 0, deltaSeconds: 0 }, { elapsedSeconds: 0, deltaSeconds: 0 }]);
  });

  it('preserves analytic phase and custom fields for intersection sample types', () => {
    type Sample = AnalyticSample & { id: string };
    const point = (phase: number): Sample => ({ phase, x: phase, y: 0, id: 'dot' });
    const source: AnalyticMotion<Sample> = {
      kind: 'analytic', bounds: createEllipseMotion().bounds, periodSeconds: 1, sample: point, at: point,
    };
    const motion: MotionSource = source;
    if (motion.kind === 'analytic') expect(motion.at(1).phase).toBe(1);
    animate(source, ({ id, phase }) => {
      expect([id, phase]).toEqual(['dot', 0]);
    }, { autoplay: false }).dispose();
  });

  it('shares stateful ownership with adapters and releases it after faults and disposal', () => {
    const source = createLorenzMotion();
    const options = { autoplay: false };
    const mount = () => createController({
      ...options, source, target: {}, measureViewport: () => ({ width: 10, height: 10 }), render() {},
    });
    const initial = source.snapshot();
    source.step(1 / 120);
    const advanced = source.snapshot();
    expect(() => animate(source, () => { throw Error('failed callback'); }, options)).toThrow('failed callback');
    const times: number[] = [];
    const c = animate(source, (sample) => { times.push(sample.timeSeconds); }, options);
    expect(() => mount()).toThrow(/stateful/);
    c.reset();
    c.dispose();
    expect(times).toEqual([advanced.timeSeconds, initial.timeSeconds]);
    mount().dispose();
  });

  it.each([0, -1, Infinity, NaN])('rejects invalid fps %s before mounting or sampling', (fps) => {
    const source = createLorenzMotion();
    let calls = 0;
    expect(() => animate(source, () => calls++, { autoplay: false, fps })).toThrow(/fps/);
    expect(calls).toBe(0);
    animate(source, () => {}, { autoplay: false }).dispose();
  });
});

describe('render cadence', () => {
  it.each([10, 15])('delivers every available %i Hz tick while limiting simulation advances', (hz) => {
    const { fire } = mockClock();
    const timings: Timing[] = [];
    const c = createPlayback({ source: createEllipseMotion(), fps: hz,
      render(_sample, timing) { timings.push(timing); } });
    for (let i = 0; i <= hz; i++) fire(i * 1000 / hz);
    expect(timings).toHaveLength(hz + 1);
    expect(timings.at(-1)?.elapsedSeconds).toBeCloseTo(hz * 0.05, 12);
    fire(5000);
    expect(timings).toHaveLength(hz + 2);
    expect(timings.at(-1)?.deltaSeconds).toBeCloseTo(0.05, 12);
    c.dispose();
  });

  it.each([60, 120, 144])('delivers 24 callbacks per active second at %i Hz, without sampling skipped frames', (hz) => {
    const { fire } = mockClock();
    const motion = createEllipseMotion();
    let calls = 0;
    const source = { ...motion, sample(seconds: number) { calls++; return motion.sample(seconds); } };
    const timings: Timing[] = [];
    const c = createPlayback({ source, fps: 24, render(sample, timing) {
      expect(sample).toEqual(motion.sample(timing.elapsedSeconds));
      timings.push(timing);
    } });
    for (let i = 0; i <= 2 * hz; i++) fire(i * 1000 / hz);
    expect(calls).toBe(49);
    expect(timings).toHaveLength(49);
    expect(timings.at(-1)?.elapsedSeconds).toBeCloseTo(2, 10);
    expect(timings.reduce((sum, t) => sum + t.deltaSeconds, 0)).toBeCloseTo(2, 10);
    c.dispose();
  });

  it('keeps stateful integration independent of delivery and redraws only the last presented sample', () => {
    const { fire } = mockClock();
    const source = createLorenzMotion();
    const reference = createLorenzMotion();
    const times: number[] = [];
    const c = createController({
      source, fps: 5, target: {}, measureViewport: () => ({ width: 100, height: 100 }),
      render({ sample }) { times.push(sample.timeSeconds); },
    });
    for (let i = 0; i <= 5; i++) fire(i * 20);
    for (let i = 0; i < 12; i++) reference.step(1 / 120);
    expect(source.snapshot()).toEqual(reference.snapshot());
    c.setFraming({ zoom: 2 });
    expect(times).toEqual([0.4, 0.4]);
    for (let i = 6; i <= 10; i++) fire(i * 20);
    expect(times).toHaveLength(3);
    expect(times[2]).toBeCloseTo(0.4 + 0.2 * 0.24);
    c.dispose();
  });

  it('excludes paused time from pending deltas and clears the cadence on reset', () => {
    const { fire } = mockClock();
    const timings: Timing[] = [];
    const c = createPlayback({ source: createEllipseMotion(), fps: 10,
      render(_sample, timing) { timings.push(timing); } });
    fire(0);
    fire(50);
    c.pause();
    c.resume();
    fire(10000);
    fire(10050);
    expect(timings.at(-1)).toEqual({ elapsedSeconds: 0.1, deltaSeconds: 0.1 });
    fire(10100);
    c.reset();
    fire(20000);
    fire(20050);
    expect(timings).toHaveLength(3);
    expect(timings.at(-1)).toEqual({ elapsedSeconds: 0, deltaSeconds: 0 });
    fire(20100);
    expect(timings.at(-1)).toEqual({ elapsedSeconds: 0.1, deltaSeconds: 0.1 });
    c.dispose();
  });
});

it('projects arbitrary helix samples with the marker mapping and retains earlier frame settings', () => {
  const source = createHelixMotion({ phase: 0.5 });
  const frames: Frame<HelixSample>[] = [];
  const controller = createController({
    source, target: {}, autoplay: false, measureViewport: () => ({ width: 800, height: 600 }),
    render(frame) { frames.push(frame); },
  });
  const first = frames[0];
  expect(first.screen).toMatchObject({ x: 684, y: 300 });
  expect(first.projectSample(first.sample)).toEqual(first.screen);
  expect(first.projectSample(source.at(1)).y).toBe(584);
  controller.setMarkerScale(false);
  expect(frames[1].projectSample(first.sample).scale).toBe(1);
  controller.setFraming({ fit: 'stretch' });
  expect(frames[2].projectSample(first.sample).x).toBe(800);
  expect(first.projectSample(first.sample)).toEqual(first.screen);
  controller.dispose();
});

it('maps raw stateful samples separately from the interpolated live position', () => {
  const { fire } = mockClock();
  const source = createLorenzMotion();
  const initial = source.snapshot();
  const controller = createController({
    source, target: {}, measureViewport: () => ({ width: 232, height: 232 }),
    framing: { bounds: { minX: 0, maxX: 2, minY: 0, maxY: 2 } },
    mapSample: ({ x, z }) => ({ x: x * x, y: z, scale: 0.6 }),
    markerScale: { strength: 2, min: 0.4 },
    render({ sample, screen, projectSample, elapsedSeconds }) {
      const current = projectSample(sample);
      expect(current.x).toBeCloseTo(16 + sample.x ** 2 * 100);
      expect(current.y).toBeCloseTo(16 + sample.z * 100);
      expect(current.scale).toBe(0.4);
      if (elapsedSeconds > 0) {
        expect(screen.x).toBeCloseTo(16 + (initial.x ** 2 * 0.8 + sample.x ** 2 * 0.2) * 100);
        expect(screen.x).not.toBe(current.x);
      }
    },
  });
  fire(0);
  fire(10);
  controller.dispose();
});

it('suspends a collapsed viewport even between capped frames without a resize observer', () => {
  const { fire } = mockClock();
  const source = createLorenzMotion();
  const initial = source.snapshot();
  let width = 100;
  const controller = createController({
    source, target: {}, fps: 1,
    measureViewport: () => ({ width, height: 100 }),
    render() {},
  });
  fire(0);
  width = 0;
  fire(25);
  expect(controller.isPaused()).toBe(true);
  expect(source.snapshot()).toEqual(initial);
  controller.dispose();
});

it('does not apply a built-in projection to custom sources with matching names', () => {
  mockClock();
  const custom = { kind: 'analytic' as const, name: 'helix', bounds: createEllipseMotion().bounds, periodSeconds: 1,
    sample: (phase: number) => ({ x: 1, y: 2, phase }), at: (phase: number) => ({ x: 1, y: 2, phase }) };
  const controller = createController({
    source: custom, target: {}, measureViewport: () => ({ width: 100, height: 100 }),
    render(frame) { expect(frame.pose).toEqual({ x: 1, y: 2 }); },
  });
  controller.dispose();
});
