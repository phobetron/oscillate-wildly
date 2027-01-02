import { describe, expect, it } from '@rstest/core';
import { animateCanvas, renderCanvasMarker } from '../../../src/canvas';
import { createCanvasPath } from '../../../src/canvas/path';
import { createHelixMotion } from '../../../src/motions/helix';
import { createEllipseMotion } from '../../../src/motions/ellipse';
import type { AnalyticMotion } from '../../../src/core';
import { mockBrowser } from '../support/browser';
import { canvas, context } from './fixtures';

describe('createCanvasPath', () => {
  it('draws the complete open helix and leaves closed curves continuous', () => {
    const drawing = context();
    const helixMotion = createHelixMotion({ periodSeconds: 1, turns: 1, length: 2 });
    const helix = animateCanvas(canvas(drawing.value), helixMotion, {
      autoplay: false,
      framing: { fit: 'stretch' },
      render: createCanvasPath(helixMotion, { maxSegments: 4 }),
    });
    expect(drawing.operations.filter(([name]) => name === 'moveTo' || name === 'lineTo').map(([name]) => name))
      .toEqual(['moveTo', 'lineTo', 'lineTo', 'lineTo', 'lineTo']);
    expect(drawing.operations).toContainEqual(['moveTo', 200, 0]);
    expect(drawing.operations).toContainEqual(['lineTo', 200, 100]);
    helix.dispose();
    drawing.operations.length = 0;
    const ellipseMotion = createEllipseMotion();
    const ellipse = animateCanvas(canvas(drawing.value), ellipseMotion, {
      autoplay: false,
      render: createCanvasPath(ellipseMotion, { maxSegments: 4 }),
    });
    expect(drawing.operations.filter(([name]) => name === 'moveTo')).toHaveLength(1);
    expect(drawing.operations.filter(([name]) => name === 'lineTo')).toHaveLength(4);
    ellipse.dispose();
  });

  it('keeps the path aligned when setFraming receives the same object with a new zoom', () => {
    const motion = createEllipseMotion();
    const path = createCanvasPath(motion, { maxSegments: 4 });
    const drawing = context();
    const framing = { zoom: 1 };
    const controller = animateCanvas(canvas(drawing.value), motion, {
      autoplay: false, framing,
      render(frame, ctx) {
        path(frame, ctx);
        renderCanvasMarker(frame, ctx);
      },
    });
    drawing.operations.length = 0;
    framing.zoom = 0.5;
    controller.setFraming(framing);
    expect(drawing.operations).toContainEqual(['moveTo', 100, 67]);
    expect(drawing.operations).toContainEqual(['arc', 100, 67, 5, 0, Math.PI * 2]);
    controller.dispose();
  });

  it('reuses sampled geometry until framing or viewport changes', () => {
    const browser = mockBrowser();
    let samples = 0;
    const analytic: AnalyticMotion = {
      kind: 'analytic', periodSeconds: 1,
      bounds: { minX: -1, maxX: 1, minY: -1, maxY: 1 },
      sample: () => ({ x: 0, y: 0, phase: 0 }),
      at: (phase) => { samples += 1; return { x: phase, y: phase, phase }; },
    };
    const path = createCanvasPath(analytic, { maxSegments: 32 });
    const drawing = context();
    const target = canvas(drawing.value);
    const controller = animateCanvas(target, analytic, { autoplay: false, render: path });
    const initialSamples = samples;
    const initialDrawing = [...drawing.operations];

    drawing.operations.length = 0;
    controller.reset();

    expect(initialSamples).toBeGreaterThan(0);
    expect(samples).toBe(initialSamples);
    expect(drawing.operations).toEqual(initialDrawing);

    drawing.operations.length = 0;
    controller.setFraming({ fit: 'stretch', offsetX: 0.05, zoom: 2 });

    expect(samples).toBeGreaterThan(initialSamples);
    expect(drawing.operations).toContainEqual(['moveTo', 110, 50]);
    expect(drawing.operations).toContainEqual(['lineTo', 310, 150]);

    const framedSamples = samples;
    drawing.operations.length = 0;
    const rect = target.getBoundingClientRect();
    target.getBoundingClientRect = () => ({ ...rect, width: 400 });
    browser.resizeCallbacks.get(target)!();

    expect(samples).toBeGreaterThan(framedSamples);
    expect(drawing.operations).toContainEqual(['moveTo', 220, 50]);
    expect(drawing.operations).toContainEqual(['lineTo', 620, 150]);
    controller.dispose();
  });

  it('keeps the path aligned with the marker when reused with a different sample mapping', () => {
    const motion: AnalyticMotion = {
      kind: 'analytic', periodSeconds: 1,
      bounds: { minX: -1, maxX: 1, minY: -1, maxY: 1 },
      sample: () => ({ x: 0, y: 0, phase: 0 }),
      at: (phase) => ({ x: phase, y: 0, phase }),
    };
    const path = createCanvasPath(motion, { maxSegments: 1 });
    const drawing = context();
    const target = canvas(drawing.value);
    for (const x of [-1, 1]) {
      drawing.operations.length = 0;
      const controller = animateCanvas(target, motion, {
        autoplay: false,
        mapSample: (sample) => ({ x, y: sample.phase, scale: 2 }),
        render(frame, context) {
          path(frame, context);
          renderCanvasMarker(frame, context);
        },
      });
      const projectedX = x < 0 ? 66 : 134;
      expect(drawing.operations).toContainEqual(['moveTo', projectedX, 50]);
      expect(drawing.operations).toContainEqual(['lineTo', projectedX, 84]);
      expect(drawing.operations).toContainEqual(['arc', projectedX, 50, 10, 0, Math.PI * 2]);
      controller.dispose();
    }
  });
});
