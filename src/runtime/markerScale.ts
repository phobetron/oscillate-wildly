import type { MarkerScaleOptions, Pose } from '../core';

/** Snapshot and validate settings once, rather than once per animation frame. */
export const createMarkerScaleMapper = (options: MarkerScaleOptions = {}): ((pose: Pose) => Pose) => {
  if (options === false) return (pose) => (pose.scale ?? 1) === 1 ? pose : { ...pose, scale: 1 };
  const strength = options.strength ?? 1;
  const minimum = options.min ?? 0;
  const maximum = options.max ?? Infinity;
  if (![strength, minimum].every((value) => Number.isFinite(value) && value >= 0)
    || (options.max !== undefined && (!Number.isFinite(maximum) || maximum < 0))) {
    throw new RangeError('Marker strength and scale limits must be finite and nonnegative');
  }
  if (minimum > maximum) throw new RangeError('Minimum marker scale must not exceed maximum marker scale');
  if (strength === 1 && minimum === 0 && maximum === Infinity) return (pose) => pose;

  return (pose) => {
    const native = pose.scale ?? 1;
    if (!Number.isFinite(native) || native < 0) throw new RangeError('Motion marker scale must be finite and nonnegative');
    const amplified = strength === 1 ? native : strength === 0 ? 1 : 1 + strength * (native - 1);
    const scale = Math.max(minimum, Math.min(maximum, amplified));
    if (!Number.isFinite(scale)) throw new RangeError('Resulting marker scale must be finite');
    return scale === native ? pose : { ...pose, scale };
  };
};
