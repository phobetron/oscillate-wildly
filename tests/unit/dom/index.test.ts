import { describe, expect, test } from '@rstest/core';
import { animateDom } from '../../../src/dom';
import { fixedMotion } from '../support/adapters';

const element = (
  width: number,
  height: number,
  style: Partial<CSSStyleDeclaration> = {},
): HTMLElement => ({
  style: { transform: '', opacity: '', ...style },
  getBoundingClientRect: () => ({ width, height }),
}) as unknown as HTMLElement;

describe('animateDom', () => {
  test('requires an existing viewport element', () => {
    const marker = element(0, 0);

    expect(() => animateDom(
      { viewport: undefined, marker } as unknown as { viewport: HTMLElement; marker: HTMLElement },
      fixedMotion({ x: 0, y: 0 }),
      { autoplay: false },
    )).toThrow('animateDom requires a viewport element');
  });

  test('does not change viewport sizing or overflow styles', () => {
    const viewport = element(200, 100, { width: '200px', height: '100px', overflow: 'visible' });
    const marker = element(0, 0);

    const controller = animateDom({ viewport, marker }, fixedMotion({ x: 0, y: 0 }), { autoplay: false });

    expect(viewport.style.width).toBe('200px');
    expect(viewport.style.height).toBe('100px');
    expect(viewport.style.overflow).toBe('visible');
    controller.dispose();
  });

  test('uses mapped CSS pixels and appearance, then restores marker styles on dispose', () => {
    const viewport = element(200, 100);
    const marker = element(0, 0, { transform: 'rotate(10deg)', opacity: '0.7' });

    const controller = animateDom(
      { viewport, marker },
      fixedMotion({ x: 1, y: 0 }),
      {
        autoplay: false,
        mapSample: (sample) => ({ x: -sample.x, y: sample.y, scale: 0.5, opacity: 0.25 }),
      },
    );

    expect(marker.style.transform).toBe('translate(66px, 50px) translate(-50%, -50%) scale(0.5) rotate(10deg)');
    expect(marker.style.opacity).toBe('0.25');
    controller.dispose();
    expect(marker.style.transform).toBe('rotate(10deg)');
    expect(marker.style.opacity).toBe('0.7');
  });

  test('hands the complete frame and elements to a custom renderer', () => {
    const viewport = element(200, 100);
    const marker = element(0, 0, { transform: 'rotate(10deg)', opacity: '0.7' });
    let calls = 0;

    const controller = animateDom({ viewport, marker }, fixedMotion({ x: 0, y: 0 }), {
      autoplay: false,
      render: (frame, targets) => {
        calls += 1;
        expect(frame.sample).toEqual({ x: 0, y: 0, phase: 0 });
        expect(frame.screen).toMatchObject({ x: 100, y: 50 });
        expect(frame.project({ x: 1, y: 1 })).toMatchObject({ x: 134, y: 84 });
        expect(targets).toEqual({ viewport, marker });
      },
    });

    expect(calls).toBe(1);
    expect(marker.style.transform).toBe('rotate(10deg)');
    expect(marker.style.opacity).toBe('0.7');
    controller.dispose();
  });

  test('allows independent controllers for multiple markers in one viewport', () => {
    const viewport = element(100, 100);
    const firstMarker = element(0, 0);
    const secondMarker = element(0, 0);

    const first = animateDom({ viewport, marker: firstMarker }, fixedMotion({ x: -0.5, y: 0 }), { autoplay: false });
    const second = animateDom({ viewport, marker: secondMarker }, fixedMotion({ x: 0.5, y: 0 }), { autoplay: false });

    expect(firstMarker.style.transform).toBe('translate(33px, 50px) translate(-50%, -50%)');
    expect(secondMarker.style.transform).toBe('translate(67px, 50px) translate(-50%, -50%)');
    first.dispose();
    expect(firstMarker.style.transform).toBe('');
    expect(secondMarker.style.transform).toBe('translate(67px, 50px) translate(-50%, -50%)');
    second.dispose();
    expect(secondMarker.style.transform).toBe('');
  });

  test('does not render when the viewport has zero size', () => {
    const viewport = element(0, 100);
    const marker = element(0, 0, { transform: 'rotate(10deg)', opacity: '0.7' });

    const controller = animateDom({ viewport, marker }, fixedMotion({ x: 0, y: 0, opacity: 0.25 }), { autoplay: false });

    expect(marker.style.transform).toBe('rotate(10deg)');
    expect(marker.style.opacity).toBe('0.7');
    controller.dispose();
  });
});
