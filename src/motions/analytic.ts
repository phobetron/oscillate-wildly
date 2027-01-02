import type { AnalyticMotion, AnalyticMotionOptions, AnalyticSample, Bounds } from '../core';
import { model, type Model } from './model';

const checkedPhase = (phase: number): number => {
  if (!Number.isFinite(phase) || phase < 0 || phase > 1) {
    throw new RangeError('phase must be a finite number between zero and one');
  }
  return phase;
};

export const createAnalyticMotion = <Sample extends AnalyticSample>(
  name: Model,
  bounds: Bounds,
  defaultPeriod: number,
  options: AnalyticMotionOptions,
  atPhase: (phase: number, pathSegment?: number) => Sample,
): AnalyticMotion<Sample> & { [model]: Model } => {
  const periodSeconds = options.periodSeconds ?? defaultPeriod;
  if (!Number.isFinite(periodSeconds) || periodSeconds <= 0) {
    throw new RangeError('periodSeconds must be a finite number greater than zero');
  }
  const direction = options.direction ?? 'forward';
  if (direction !== 'forward' && direction !== 'reverse') {
    throw new RangeError('direction must be forward or reverse');
  }
  const initialPhase = checkedPhase(options.phase ?? (direction === 'forward' ? 0 : 1));
  const lowerBoundary = -initialPhase * periodSeconds;
  const upperBoundary = (1 - initialPhase) * periodSeconds;

  return {
    kind: 'analytic',
    [model]: name,
    bounds,
    periodSeconds,
    at: (phase) => atPhase(checkedPhase(phase)),
    sample(seconds) {
      if (!Number.isFinite(seconds)) {
        throw new RangeError('seconds must be finite');
      }
      const signedSeconds = direction === 'forward' ? seconds : -seconds;
      const remainder = signedSeconds % periodSeconds;
      // The remainder and the segment must use the same wrap, especially for
      // fractional periods whose division can round to the next integer.
      let crossing = 0;
      let phase = initialPhase;
      // At a seam, land on the endpoint where the next traverse begins.
      // Zero remainder repeats the configured start, including either endpoint.
      if (remainder > upperBoundary || (remainder > 0 && remainder === upperBoundary && direction === 'forward')) {
        phase = (remainder - upperBoundary) / periodSeconds;
        crossing = 1;
      } else if (remainder < lowerBoundary || (remainder < 0 && remainder === lowerBoundary && direction === 'reverse')) {
        phase = 1 + (remainder - lowerBoundary) / periodSeconds;
        crossing = -1;
      } else if (remainder !== 0) {
        phase = Math.max(0, Math.min(1, initialPhase + remainder / periodSeconds));
      }
      const segment = name === 'helix'
        ? Math.round((signedSeconds - remainder) / periodSeconds) + crossing
        : undefined;
      return atPhase(phase, segment);
    },
  };
};
