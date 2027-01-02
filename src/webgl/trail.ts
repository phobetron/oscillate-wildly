import type { MotionSample, Pose, ProjectedPose, Viewport } from '../core';
import { createTrailHistory } from '../runtime/trail';
import { drawMarker } from './controller';
import type { WebGLDrawing } from './controller';
import { required } from './renderer';
import type { GeometryContext, WebGLColor } from './renderer';

export interface WebGLTrailOptions extends WebGLTrailStyle {
  /** Maximum retained positions. Must be a positive safe integer. Defaults to 128. */
  readonly maxSamples?: number;
  /** Opaque color for the whole tail. Defaults to the current marker color, or red when skipped. */
  readonly color?: WebGLTrailStyle['color'];
}

export const createTrailDrawing = <Sample extends MotionSample>(trail: WebGLTrailOptions): WebGLDrawing<Sample> => {
  const history = createTrailHistory<{ pose: Pose; visibilityDepth: number }>(trail.maxSamples);
  if (!Number.isFinite(trail.width ?? 1) || (trail.width ?? 1) < 0) {
    throw new RangeError('WebGL trail width must be finite and non-negative');
  }
  if (trail.color && (trail.color.length !== 3
    || !trail.color.every((channel) => Number.isFinite(channel) && channel >= 0 && channel <= 1))) {
    throw new RangeError('WebGL trail color must contain three RGB channels in [0, 1]');
  }
  return {
    clear: history.clear,
    attach(renderer) {
      const surface = createTrailRenderer(renderer.geometry);
      return {
        update({ frame, planarDepth }) {
          const { pose } = frame;
          if (![pose.x, pose.y, pose.z ?? 0, planarDepth].every(Number.isFinite)) {
            throw new RangeError('WebGL trail coordinates and visibility depth must be finite');
          }
          history.add({ pose: { ...pose }, visibilityDepth: planarDepth }, frame.elapsedSeconds, frame.pathSegment);
        },
        draw(input) {
          const { frame, camera, marker } = input;
          for (const samples of history.segments()) {
            const positions = samples.map((retained) => {
              const projected = frame.project(retained.pose);
              return camera ? projected : { ...projected, visibilityDepth: retained.visibilityDepth };
            });
            surface.drawTrail(positions, frame.viewport, { width: trail.width, color: trail.color ?? marker?.color });
          }
          drawMarker(renderer, input);
        },
        dispose: surface.dispose,
      };
    },
  };
};

interface WebGLTrailStyle {
  /** Full width in CSS pixels, independent of marker scale. Defaults to 1. */
  readonly width?: number;
  readonly color?: WebGLColor;
}

const trailVertex = `
attribute vec3 corner;
varying SURFACE_DEPTH_PRECISION float surfaceDepth;
void main() {
  gl_Position = vec4(corner, 1.0);
  surfaceDepth = gl_Position.z;
}
`;

const trailFragment = `
precision mediump float;
LIGHTING_SOURCE
uniform vec3 color;
void main() {
  gl_FragColor = shade(color);
}
`;

const createTrailRenderer = ({ gl, bindGeometry, geometryProgram, applyLighting, deleteGeometryProgram }: GeometryContext) => {
  let trailProgram: WebGLProgram | undefined;
  let trailBuffer: WebGLBuffer | undefined;
  let trailColor!: WebGLUniformLocation;
  let trailVertices = new Float32Array(0);
  let trailBufferCapacity = 0;
  let trailSubmittedFloats = 0;

  return {
    drawTrail(positions: readonly (ProjectedPose & { readonly visibilityDepth: number })[], viewport: Viewport, options: WebGLTrailStyle): void {
      const trailWidth = options.width ?? 1;
      const rgb = options.color ?? [1, 0, 0];
      if (!Number.isFinite(trailWidth) || trailWidth < 0) {
        throw new RangeError('WebGL trail width must be finite and non-negative');
      }
      if (rgb.length !== 3 || !rgb.every((value) => Number.isFinite(value) && value >= 0 && value <= 1)) {
        throw new RangeError('WebGL trail color must contain three RGB channels in [0, 1]');
      }
      let segments = 0;
      for (let index = 0; index < positions.length; index++) {
        const position = positions[index];
        if (![position.x, position.y, position.visibilityDepth].every(Number.isFinite)) {
          throw new RangeError('WebGL trail position and visibility depth must be finite');
        }
        const previous = positions[index - 1];
        if (previous && (previous.x !== position.x || previous.y !== position.y)) segments++;
      }
      if (trailWidth === 0 || segments === 0) return;

      // Allocate only when a trail has visible geometry to submit. Existing
      // marker-only users keep exactly the same GPU resource footprint.
      if (!trailProgram) {
        try {
          trailProgram = geometryProgram(trailVertex, trailFragment);
          trailBuffer = required(gl.createBuffer(), 'trail buffer');
          trailColor = required(gl.getUniformLocation(trailProgram, 'color'), 'trail color uniform');
        } catch (error) {
          if (trailProgram) deleteGeometryProgram(trailProgram);
          if (trailBuffer) gl.deleteBuffer(trailBuffer);
          trailProgram = trailBuffer = undefined;
          throw error;
        }
      }
      const floats = segments * 18;
      let changed = floats !== trailSubmittedFloats;
      if (trailVertices.length < floats) {
        trailVertices = new Float32Array(Math.max(floats, trailVertices.length * 2));
        changed = true;
      }
      let offset = 0;
      const appendFloat = (value: number): void => {
        const packed = Math.fround(value);
        if (trailVertices[offset] !== packed) changed = true;
        trailVertices[offset++] = packed;
      };
      const append = (x: number, y: number, visibilityDepth: number): void => {
        appendFloat(x * 2 / viewport.width - 1);
        appendFloat(1 - y * 2 / viewport.height);
        appendFloat(visibilityDepth * 2 - 1);
      };
      for (let index = 1; index < positions.length; index++) {
        const a = positions[index - 1];
        const b = positions[index];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const length = Math.hypot(dx, dy);
        if (length === 0) continue;
        const nx = -dy / length * trailWidth / 2;
        const ny = dx / length * trailWidth / 2;
        // Segment quads avoid implementation-dependent GL line width limits.
        // Keep each endpoint's depth so hardware clips and interpolates it,
        // including segments crossing either camera plane or viewport edge.
        append(a.x + nx, a.y + ny, a.visibilityDepth);
        append(a.x - nx, a.y - ny, a.visibilityDepth);
        append(b.x + nx, b.y + ny, b.visibilityDepth);
        append(b.x + nx, b.y + ny, b.visibilityDepth);
        append(a.x - nx, a.y - ny, a.visibilityDepth);
        append(b.x - nx, b.y - ny, b.visibilityDepth);
      }
      bindGeometry();
      gl.bindBuffer(gl.ARRAY_BUFFER, trailBuffer!);
      if (trailBufferCapacity < trailVertices.length) {
        gl.bufferData(gl.ARRAY_BUFFER, trailVertices.byteLength, gl.DYNAMIC_DRAW);
        trailBufferCapacity = trailVertices.length;
        changed = true;
      }
      // Lighting and color changes redraw without resubmitting identical geometry.
      if (changed) gl.bufferSubData(gl.ARRAY_BUFFER, 0, trailVertices.subarray(0, offset));
      trailSubmittedFloats = offset;
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
      gl.depthFunc(gl.LEQUAL);
      gl.useProgram(trailProgram);
      applyLighting(trailProgram!);
      gl.uniform3f(trailColor, rgb[0], rgb[1], rgb[2]);
      gl.drawArrays(gl.TRIANGLES, 0, offset / 3);
    },
    dispose(): void {
      if (trailProgram) deleteGeometryProgram(trailProgram);
      if (trailBuffer) gl.deleteBuffer(trailBuffer);
    },
  };
};
