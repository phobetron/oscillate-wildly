import type { AnalyticMotion, AnalyticSample, Frame, Pose } from '../core';

export interface CanvasPathOptions {
  readonly color?: string | CanvasGradient | CanvasPattern;
  /** Line width in CSS pixels. Defaults to 1. */
  readonly width?: number;
  /** Caps sampling work. Defaults to 2048. */
  readonly maxSegments?: number;
}

type PathRenderer<Sample> = (
  frame: Pick<Frame<Sample>, 'projectSample'>,
  context: CanvasRenderingContext2D,
) => void;

/**
 * Returns a cached path renderer for the same analytic source mounted by
 * animateCanvas. It resamples when projection changes and refines until its
 * sampled segments are about two CSS pixels.
 */
export function createCanvasPath<S extends AnalyticSample, M extends AnalyticMotion<S> = AnalyticMotion<S>>(
  source: M,
  options?: CanvasPathOptions,
): PathRenderer<ReturnType<M['at']>>;
export function createCanvasPath<S extends AnalyticSample>(
  source: Pick<AnalyticMotion<S>, 'at'>,
  options: CanvasPathOptions = {},
): PathRenderer<S> {
  const maxSegments = options.maxSegments ?? 2048;
  if (!Number.isSafeInteger(maxSegments) || maxSegments < 1) {
    throw new RangeError('maxSegments must be a positive integer');
  }
  let previousProjectSample: Frame<S>['projectSample'] | undefined;
  let points: { position: Pose; pathSegment: number | undefined }[] = [];

  return (frame, context) => {
    if (frame.projectSample !== previousProjectSample) {
      const project = (phase: number) => {
        const sample = source.at(phase);
        return { position: frame.projectSample(sample), pathSegment: sample.pathSegment };
      };
      let segments = Math.min(32, maxSegments);
      let sampled = Array.from({ length: segments + 1 }, (_, index) => project(index / segments));
      while (segments < maxSegments) {
        let longest = 0;
        for (let index = 1; index < sampled.length; index += 1) {
          if (sampled[index].pathSegment !== sampled[index - 1].pathSegment) continue;
          longest = Math.max(longest, Math.hypot(
            sampled[index].position.x - sampled[index - 1].position.x,
            sampled[index].position.y - sampled[index - 1].position.y,
          ));
        }
        if (longest <= 2) break;
        segments = Math.min(segments * 2, maxSegments);
        sampled = Array.from({ length: segments + 1 }, (_, index) => project(index / segments));
      }
      points = sampled;
      previousProjectSample = frame.projectSample;
    }
    if (points.length < 2) return;

    context.save();
    try {
      context.strokeStyle = options.color ?? 'rgba(255, 0, 0, 0.3)';
      context.lineWidth = options.width ?? 1;
      context.beginPath();
      context.moveTo(points[0].position.x, points[0].position.y);
      for (let index = 1; index < points.length; index += 1) {
        const { position, pathSegment } = points[index];
        if (pathSegment !== points[index - 1].pathSegment) context.moveTo(position.x, position.y);
        else context.lineTo(position.x, position.y);
      }
      context.stroke();
    } finally {
      context.restore();
    }
  };
}
