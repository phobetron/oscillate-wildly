import type { Bounds, OrthographicCamera, Point3D } from '../core';
import type { Model } from '../motions/model';
import { depthScale } from '../runtime/presentation';

/**
 * Project the point's offset from the motion center onto the axis toward the
 * viewer. Use the model's extent on that axis, independent of clipping planes.
 */
export function cameraDepth(
  point: Point3D, camera: OrthographicCamera, model: Model | undefined, source: { readonly bounds: Bounds },
): number {
  const { position, target } = camera;
  const x = position.x - (target?.x ?? 0);
  const y = position.y - (target?.y ?? 0);
  const z = position.z - (target?.z ?? 0);
  const distance = Math.hypot(x, y, z);
  const dx = x / distance, dy = y / distance, dz = z / distance;
  const offset = point.x * dx + point.y * dy + point.z * dz;

  switch (model) {
    case 'ellipse': {
      const { maxX: radiusX, maxY: radiusY } = source.bounds;
      return depthScale(offset, Math.hypot(dx * radiusX, dy * radiusY, dz * radiusY));
    }
    case 'rose':
      return depthScale(offset, 1);
    case 'helix': {
      // The helix runs from zero to length along +Z inside this cylinder.
      const halfLength = source.bounds.maxY / 2;
      const radius = source.bounds.maxX;
      return depthScale(offset - dz * halfLength, Math.hypot(dx, dy) * radius + Math.abs(dz) * halfLength);
    }
    case 'lissajous':
      return depthScale(offset, Math.abs(dx) + Math.abs(dy) + Math.abs(dz));
    case 'lorenz':
      // Match the nominal center and scale of the planar Y/Z view.
      return depthScale(offset - dz * 27.5, 27.5);
    case 'vander-pol':
      return depthScale(offset, 3);
    default: {
      // Host-defined coordinates use the current camera view's nominal reach.
      const { minX, maxX, minY, maxY } = camera.bounds;
      const reach = Math.max(maxX - minX, maxY - minY) / 2;
      const relative = (point.x - (target?.x ?? 0)) * dx + (point.y - (target?.y ?? 0)) * dy
        + (point.z - (target?.z ?? 0)) * dz;
      return depthScale(relative, reach);
    }
  }
}
