import { describe, expect, it } from '@rstest/core';
import { animateCanvas, renderCanvasMarker } from '../../../src/canvas';
import { createEllipseMotion } from '../../../src/motions/ellipse';
import { fixedMotion } from '../support/adapters';
import { canvas, context, frame } from './fixtures';

describe('Canvas adapter and marker', () => {
  it('preserves configured bitmap dimensions and renders in CSS pixels', () => {
    const drawing = context();
    const target = canvas(drawing.value);
    const measure = target.getBoundingClientRect;
    let measurements = 0;
    target.getBoundingClientRect = () => {
      measurements += 1;
      return measure.call(target);
    };
    const controller = animateCanvas(target, fixedMotion(), { autoplay: false });

    expect(measurements).toBe(1);
    expect(target.width).toBe(400);
    expect(target.height).toBe(200);
    expect(drawing.operations).toContainEqual(['clearRect', 0, 0, 400, 200]);
    expect(drawing.operations).toContainEqual(['scale', 2, 2]);
    expect(drawing.operations).toContainEqual(['arc', 100, 50, 5, 0, Math.PI * 2]);
    controller.dispose();
  });

  it('replaces the marker with a custom renderer while clearing the backing bitmap', () => {
    const drawing = context();
    let position: { x: number; y: number } | undefined;
    const controller = animateCanvas(canvas(drawing.value), fixedMotion(), {
      autoplay: false,
      framing: { offsetX: 1 },
      render: (frame, context) => {
        expect(context).toBe(drawing.value);
        position = frame.screen;
      },
    });

    expect(position).toEqual(expect.objectContaining({ x: 300, y: 50 }));
    expect(drawing.operations.some(([name]) => name === 'arc')).toBe(false);
    expect(drawing.operations).toContainEqual(['clearRect', 0, 0, 400, 200]);
    controller.dispose();
  });

  it('draws opposite phases of an edge-on ellipse at the same center with different sizes', () => {
    const drawing = context();
    for (const phase of [0, 0.5]) {
      const motion = createEllipseMotion({ phase, inclination: Math.PI / 2, radiusY: 8 });
      const controller = animateCanvas(canvas(drawing.value), motion, { autoplay: false, marker: { radius: 10 } });
      controller.dispose();
    }
    const arcs = drawing.operations.filter(([name]) => name === 'arc');
    expect(arcs.map(op => op[3])).toEqual([15, 5]);
    for (const arc of arcs) {
      expect(arc[1]).toBeCloseTo(100);
      expect(arc[2]).toBe(50);
    }
  });

  it('honors marker customization', () => {
    const drawing = context();
    renderCanvasMarker(frame(3, 4), drawing.value, { radius: 7, color: 'blue' });
    expect(drawing.operations).toContainEqual(['arc', 3, 4, 7, 0, Math.PI * 2]);
    expect(drawing.value.fillStyle).toBe('blue');
  });

  it('applies opacity and marker scale between saving and restoring canvas state', () => {
    const drawing = context();
    renderCanvasMarker({
      ...frame(3, 4),
      pose: { x: 3, y: 4, scale: 2, opacity: 0.25 },
    }, drawing.value, { radius: 7 });
    expect(drawing.operations).toContainEqual(['arc', 3, 4, 14, 0, Math.PI * 2]);
    expect(drawing.operations).toContainEqual(['globalAlpha', 0.25]);
    expect(drawing.operations[0]).toEqual(['save']);
    expect(drawing.operations.at(-1)).toEqual(['restore']);
  });

  it('resolves marker appearance from the sample and overrides pose opacity', () => {
    const drawing = context();
    const controller = animateCanvas(canvas(drawing.value), fixedMotion({ x: 0, y: 0, opacity: 0.25 }), {
      autoplay: false,
      marker: (frame) => ({ opacity: frame.sample.phase, radius: 7, color: 'blue' }),
    });

    expect(drawing.operations).toContainEqual(['globalAlpha', 0]);
    expect(drawing.operations).toContainEqual(['arc', 100, 50, 7, 0, Math.PI * 2]);
    expect(drawing.value.fillStyle).toBe('blue');
    controller.dispose();
  });
});
