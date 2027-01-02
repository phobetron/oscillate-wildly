import type { InclinationOptions } from '../core';

/**
 * Rotate a planar motion's second axis about X once at construction. The
 * supplied extents are in planar display units, with the original Y direction
 * represented by one unit of the returned y/z basis.
 */
export function inclinedPlane({ inclination = 0 }: InclinationOptions, halfWidth: number, halfHeight: number) {
  if (!Number.isFinite(inclination)) throw new RangeError('inclination must be finite');
  // Keep the edge-on projection exactly horizontal, including with stretch framing.
  const halfTurn = Math.abs(inclination % Math.PI);
  const cos = halfTurn === Math.PI / 2 ? 0 : Math.cos(inclination);
  const sin = halfTurn === 0 ? 0 : Math.sin(inclination);
  // Frame the untilted plane so even an edge-on view keeps the same zoom.
  return {
    bounds: { minX: -halfWidth, maxX: halfWidth, minY: -halfHeight, maxY: halfHeight },
    y: (value: number) => cos === 0 ? 0 : value * cos,
    z: (value: number) => sin === 0 ? 0 : value * sin,
  };
}
