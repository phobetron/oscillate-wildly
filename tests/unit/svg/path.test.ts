import { describe, expect, test } from '@rstest/core';
import type { AnalyticSample } from '../../../src/core';
import { animateSvg } from '../../../src/svg';
import { createSvgStaticPath } from '../../../src/svg/path';
import { createHelixMotion } from '../../../src/motions/helix';
import { createEllipseMotion } from '../../../src/motions/ellipse';
import { fixedMotion } from '../support/adapters';
import { elements } from './fixtures';

describe('createSvgStaticPath', () => {
  test('draws the complete open helix and leaves closed curves continuous', () => {
    const { viewport, path } = elements();
    const helix = createSvgStaticPath({
      viewport, path,
      motion: createHelixMotion({ periodSeconds: 1, turns: 1, length: 2 }),
      framing: { fit: 'stretch' },
      maxSegments: 4,
    });
    const helixData = path.getAttribute('d')!;
    expect(helixData.match(/[ML]/g)).toEqual(['M', 'L', 'L', 'L', 'L']);
    expect(helixData.startsWith('M 100 0 ')).toBe(true);
    expect(helixData.endsWith('L 100 50')).toBe(true);
    helix.dispose();
    const ellipse = createSvgStaticPath({ viewport, path, motion: createEllipseMotion(), maxSegments: 4 });
    expect(path.getAttribute('d')!.match(/[ML]/g)).toEqual(['M', 'L', 'L', 'L', 'L']);
    ellipse.dispose();
  });

  test('redraws after framing changes and restores the supplied path on disposal', () => {
    const { viewport, path } = elements();
    const rendered = createSvgStaticPath({ viewport, path, motion: fixedMotion({ x: 0, y: 0 }), maxSegments: 4 });
    expect(path.getAttribute('d')).toBe('M 50 25 L 50 25');

    rendered.update({ offsetX: 0.5 });

    expect(path.getAttribute('d')).toBe('M 100 25 L 100 25');
    rendered.dispose();
    expect(path.getAttribute('d')).toBe('M 0 0');
  });

  test('uses the same default framing and custom sample mapping as the animated marker', () => {
    const { viewport, marker, path } = elements();
    const motion = fixedMotion();
    const mapSample = (sample: AnalyticSample) => ({ x: 1, y: sample.phase, scale: 0.5, opacity: 0.25 });
    const rendered = createSvgStaticPath({ viewport, path, motion, mapSample, maxSegments: 1 });
    const controller = animateSvg({ viewport, marker }, motion, { autoplay: false, mapSample });

    expect(path.getAttribute('d')).toBe('M 67 25 L 67 42');
    expect(marker.getAttribute('transform')).toBe('translate(67 25) scale(0.5) rotate(10)');
    expect(marker.getAttribute('opacity')).toBe('0.25');
    rendered.dispose();
    controller.dispose();
  });
});
