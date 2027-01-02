import type { Bounds, MotionSample, Pose } from '../core/types';
import { modelOf, type Model } from '../motions/model';

interface DisplaySample extends MotionSample, Pose {
  readonly angleRadians?: number;
  readonly forcingPhaseRadians?: number;
}

/** Native scale before strength and the consumer's presentation clamps. */
export const depthScale = (distance: number, reach: number): number =>
  reach === 0 ? 1 : 1 + 0.5 * Math.max(-1, Math.min(1, distance / reach));

/** Use the same planar axes for live samples and retained world-space geometry. */
export function planarPose(model: Model | undefined, point: Pose, scale = point.scale): Pose {
  const { x, y, z = 0 } = point;
  switch (model) {
    case 'helix': return { x, y: z, scale };
    case 'lorenz': return { x: 2 * y / 55, y: 2 * z / 55 - 1, scale };
    case 'vander-pol':
    case 'duffing': return { x: x / 3, y: y / 3, scale };
    default: return point;
  }
}

/** Preserve the adapters' default views without adding presentation fields to model samples. */
export function toPose(source: { readonly bounds: Bounds }, sample: DisplaySample): Pose {
  const { x, y, z, angleRadians, forcingPhaseRadians } = sample;
  const model = modelOf(source);
  switch (model) {
    case 'ellipse':
      return { x, y, scale: depthScale(z!, source.bounds.maxY) };
    case 'helix':
      return planarPose(model, sample, 0.625 + 0.375 * Math.sin(angleRadians!));
    case 'lissajous':
      return { x, y, scale: 0.625 + 0.375 * z! };
    case 'lorenz':
      return planarPose(model, sample, Math.max(0.25, Math.min(1, 0.625 + x / 80)));
    case 'vander-pol':
      return planarPose(model, sample, depthScale(z!, 3));
    case 'duffing':
      return planarPose(model, sample, 0.625 + 0.375 * Math.sin(forcingPhaseRadians!));
    case 'rose':
      return { x, y, scale: depthScale(z!, 1) };
    default: {
      const { scale, opacity } = sample;
      return { x, y, ...(z === undefined ? {} : { z }),
        ...(scale === undefined ? {} : { scale }), ...(opacity === undefined ? {} : { opacity }) };
    }
  }
}
