import type { Pose, Viewport } from '../core';
import { createTrailHistory } from '../runtime/trail';
import { writeProjectionMatrix } from './controller';
import type { WebGLDrawing } from './controller';
import { defaultMarkerColor, required, shapedColorFragment, validateMarker } from './renderer';
import type { GeometryContext, WebGLMarkerOptions } from './renderer';

export interface WebGLAccumulationOptions {
  /** Maximum retained markers. Positive safe integer; defaults to 12000. Oldest markers expire at the limit. */
  readonly maxSamples?: number;
}

export const createAccumulationDrawing = <State>(options: WebGLAccumulationOptions): WebGLDrawing<State> => {
  const accumulationLimit = options.maxSamples ?? 12000;
  const markers = createTrailHistory<WebGLMarker>(accumulationLimit);
  const markerProjection = new Float32Array(16);
  let previousMarkerTime: number | undefined;
  let previousMarker: WebGLMarker | undefined;
  let markerRendererNeedsRestore = true;
  return {
    clear() {
      markers.clear();
      previousMarkerTime = undefined;
      previousMarker = undefined;
      markerRendererNeedsRestore = true;
    },
    attach(renderer) {
      const surface = createAccumulationRenderer(renderer.geometry);
      markerRendererNeedsRestore = true;
      return {
        update({ frame, marker, planarDepth }) {
          if (marker === null) return;
          const { pose } = frame;
          const retainedMarker: WebGLMarker = {
            pose: { ...pose }, visibilityDepth: planarDepth,
            options: { radius: marker.radius ?? 5, shape: marker.shape ?? 'circle', color: [...(marker.color ?? [1, 0, 0])] as [number, number, number] },
          };
          const sameMarkerTime = frame.elapsedSeconds === previousMarkerTime;
          const markerChanged = (!sameMarkerTime || !previousMarker
            || retainedMarker.pose.x !== previousMarker.pose.x || retainedMarker.pose.y !== previousMarker.pose.y
            || (retainedMarker.pose.z ?? 0) !== (previousMarker.pose.z ?? 0)
            || (retainedMarker.pose.depth ?? 1) !== (previousMarker.pose.depth ?? 1)
            || retainedMarker.visibilityDepth !== previousMarker.visibilityDepth
            || retainedMarker.options.radius !== previousMarker.options.radius || retainedMarker.options.shape !== previousMarker.options.shape
            || retainedMarker.options.color!.length !== previousMarker.options.color!.length
            || retainedMarker.options.color!.some((channel, index) => channel !== previousMarker!.options.color![index]));
          const replacingMarker = markerChanged && sameMarkerTime;
          if (markerChanged) {
            if (![pose.x, pose.y, pose.z ?? 0, planarDepth].every(Number.isFinite)) {
              throw new RangeError('WebGL accumulated coordinates and visibility depth must be finite');
            }
            markers.add(retainedMarker, frame.elapsedSeconds);
            previousMarkerTime = frame.elapsedSeconds;
            previousMarker = retainedMarker;
          }
          if (!markerRendererNeedsRestore && markerChanged) surface.addMarker(retainedMarker, accumulationLimit, replacingMarker);
        },
        draw({ frame, camera }) {
          if (markerRendererNeedsRestore) {
            surface.setMarkers(markers.values(), accumulationLimit);
            markerRendererNeedsRestore = false;
          }
          if (markers.size === 1 && previousMarker) {
            const retained = previousMarker;
            const projected = frame.project(retained.pose);
            renderer.draw(projected, camera ? projected.visibilityDepth : retained.visibilityDepth, frame.viewport, retained.options);
          } else if (markers.size > 1) {
            // In planar mode the marker's retained clipping depth is packed into Z by the shader.
            const projectVertex = (point: Pose) => camera ? frame.project(point) : {
              ...frame.project(point), visibilityDepth: point.z ?? 0,
            };
            writeProjectionMatrix(projectVertex, frame.viewport, markerProjection);
            surface.drawMarkers(frame.viewport, markerProjection, !camera);
          }
        },
        dispose: surface.dispose,
      };
    },
  };
};

interface WebGLMarker {
  readonly pose: Pose;
  readonly visibilityDepth: number;
  readonly options: WebGLMarkerOptions;
}

const markersVertex = `
attribute vec3 corner;
attribute vec2 markerLocal;
attribute vec3 markerColor;
attribute float markerCircle;
attribute float markerRadius;
attribute float markerDepth;
uniform bool planar;
uniform mat4 projection;
uniform vec2 pixelScale;
varying mediump vec2 local;
varying mediump vec3 color;
varying mediump float circle;
varying SURFACE_DEPTH_PRECISION float surfaceDepth;
void main() {
  local = markerLocal;
  color = markerColor;
  circle = markerCircle;
  vec3 position = vec3(corner.xy, planar ? markerDepth : corner.z);
  gl_Position = projection * vec4(position, 1.0);
  gl_Position.xy += markerLocal * markerRadius * pixelScale * gl_Position.w;
  surfaceDepth = gl_Position.z;
}`;

const markerCorners = [-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1];
const markerStride = 11;
const markerSlotFloats = 6 * markerStride;

const createAccumulationRenderer = ({ gl, bindGeometry, geometryProgram, applyLighting, deleteGeometryProgram }: GeometryContext) => {
  let markersProgram: WebGLProgram | undefined;
  let markersBuffer: WebGLBuffer | undefined;
  let markersVertices = new Float32Array(0);
  let markersBufferCapacity = 0;
  let markersProjection!: WebGLUniformLocation;
  let markersPixelScale!: WebGLUniformLocation;
  let markersPlanar!: WebGLUniformLocation;
  // The next append slot is also the oldest slot once the ring is full.
  let markersNext = 0;
  let markersCount = 0;

  const validateMarkerLimit = (maxSamples: number): void => {
    if (!Number.isSafeInteger(maxSamples) || maxSamples < 1) {
      throw new RangeError('WebGL marker sample limit must be a positive safe integer');
    }
  };

  const validateWorldMarker = (marker: WebGLMarker): void => {
    validateMarker(marker.pose, marker.visibilityDepth, marker.options);
    if (!Number.isFinite(marker.pose.z ?? 0)) throw new RangeError('WebGL marker world position must be finite');
  };

  const packMarker = ({ pose, visibilityDepth, options }: WebGLMarker, slot: number): void => {
    const rgb = options.color ?? defaultMarkerColor;
    const size = (options.radius ?? 5) * (pose.depth ?? 1);
    let offset = slot * markerSlotFloats;
    for (let corner = 0; corner < markerCorners.length; corner += 2) {
      markersVertices[offset++] = pose.x;
      markersVertices[offset++] = pose.y;
      markersVertices[offset++] = pose.z ?? 0;
      markersVertices[offset++] = markerCorners[corner];
      markersVertices[offset++] = markerCorners[corner + 1];
      markersVertices[offset++] = rgb[0];
      markersVertices[offset++] = rgb[1];
      markersVertices[offset++] = rgb[2];
      markersVertices[offset++] = options.shape === 'square' ? 0 : 1;
      markersVertices[offset++] = size;
      markersVertices[offset++] = visibilityDepth;
    }
  };

  const ensureMarkerCapacity = (needed: number, maxSamples: number): boolean => {
    const previousCapacity = markersVertices.length / markerSlotFloats;
    if (previousCapacity >= needed && previousCapacity <= maxSamples) return false;
    let capacity = Math.min(maxSamples, Math.max(1, previousCapacity));
    while (capacity < needed) capacity = Math.min(maxSamples, capacity * 2);
    const vertices = new Float32Array(capacity * markerSlotFloats);
    const retained = Math.min(markersCount, capacity);
    const oldest = previousCapacity === markersCount ? markersNext : 0;
    // Growth (or a reduced limit) unwraps retained samples once; subsequent
    // appends overwrite one slot without repacking the rest of the history.
    for (let index = 0; index < retained; index++) {
      const slot = (oldest + markersCount - retained + index) % previousCapacity;
      vertices.set(markersVertices.subarray(slot * markerSlotFloats, (slot + 1) * markerSlotFloats), index * markerSlotFloats);
    }
    markersVertices = vertices;
    markersCount = retained;
    markersNext = retained % capacity;
    return true;
  };

  const uploadMarkers = (): void => {
    gl.bindBuffer(gl.ARRAY_BUFFER, markersBuffer!);
    if (markersBufferCapacity !== markersVertices.length) {
      gl.bufferData(gl.ARRAY_BUFFER, markersVertices.byteLength, gl.DYNAMIC_DRAW);
      markersBufferCapacity = markersVertices.length;
    }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, markersVertices.subarray(0, markersCount * markerSlotFloats));
  };

  return {
    setMarkers(markers: readonly WebGLMarker[], maxSamples: number): void {
      validateMarkerLimit(maxSamples);
      for (const marker of markers) validateWorldMarker(marker);
      markersCount = 0;
      markersNext = 0;
      const count = Math.min(markers.length, maxSamples);
      ensureMarkerCapacity(count, maxSamples);
      for (let index = markers.length - count; index < markers.length; index++) {
        packMarker(markers[index], markersCount++);
      }
      const capacity = markersVertices.length / markerSlotFloats;
      markersNext = capacity === 0 ? 0 : markersCount % capacity;
      if (markersBuffer && markersCount > 0) uploadMarkers();
    },
    addMarker(marker: WebGLMarker, maxSamples: number, replace: boolean): void {
      validateMarkerLimit(maxSamples);
      validateWorldMarker(marker);
      const resized = ensureMarkerCapacity(Math.min(maxSamples, markersCount + (replace && markersCount > 0 ? 0 : 1)), maxSamples);
      const capacity = markersVertices.length / markerSlotFloats;
      const slot = replace && markersCount > 0 ? (markersNext + capacity - 1) % capacity : markersNext;
      packMarker(marker, slot);
      if (!replace || markersCount === 0) {
        markersCount = Math.min(markersCount + 1, capacity);
        markersNext = (slot + 1) % capacity;
      }
      if (markersBuffer) {
        if (resized) uploadMarkers();
        else {
          gl.bindBuffer(gl.ARRAY_BUFFER, markersBuffer);
          const offset = slot * markerSlotFloats;
          gl.bufferSubData(gl.ARRAY_BUFFER, offset * Float32Array.BYTES_PER_ELEMENT,
            markersVertices.subarray(offset, offset + markerSlotFloats));
        }
      }
    },
    drawMarkers(viewport: Viewport, projection: Float32Array, planar: boolean): void {
      if (markersCount === 0) return;
      if (!markersProgram) {
        try {
          markersProgram = geometryProgram(markersVertex, shapedColorFragment,
            ['corner', 'markerLocal', 'markerColor', 'markerCircle', 'markerRadius', 'markerDepth']);
          markersBuffer = required(gl.createBuffer(), 'markers buffer');
          markersProjection = required(gl.getUniformLocation(markersProgram, 'projection'), 'markers projection uniform');
          markersPixelScale = required(gl.getUniformLocation(markersProgram, 'pixelScale'), 'markers pixel scale uniform');
          markersPlanar = required(gl.getUniformLocation(markersProgram, 'planar'), 'markers planar uniform');
          uploadMarkers();
        } catch (error) {
          if (markersProgram) deleteGeometryProgram(markersProgram);
          if (markersBuffer) gl.deleteBuffer(markersBuffer);
          markersProgram = markersBuffer = undefined;
          markersBufferCapacity = 0;
          throw error;
        }
      }
      bindGeometry();
      gl.bindBuffer(gl.ARRAY_BUFFER, markersBuffer!);
      const stride = markerStride * Float32Array.BYTES_PER_ELEMENT;
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 2, gl.FLOAT, false, stride, 3 * Float32Array.BYTES_PER_ELEMENT);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 3, gl.FLOAT, false, stride, 5 * Float32Array.BYTES_PER_ELEMENT);
      gl.enableVertexAttribArray(3);
      gl.vertexAttribPointer(3, 1, gl.FLOAT, false, stride, 8 * Float32Array.BYTES_PER_ELEMENT);
      gl.enableVertexAttribArray(4);
      gl.vertexAttribPointer(4, 1, gl.FLOAT, false, stride, 9 * Float32Array.BYTES_PER_ELEMENT);
      gl.enableVertexAttribArray(5);
      gl.vertexAttribPointer(5, 1, gl.FLOAT, false, stride, 10 * Float32Array.BYTES_PER_ELEMENT);
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
      gl.depthFunc(gl.LEQUAL);
      gl.useProgram(markersProgram!);
      applyLighting(markersProgram!);
      gl.uniformMatrix4fv(markersProjection, false, projection);
      gl.uniform2f(markersPixelScale, 2 / viewport.width, 2 / viewport.height);
      gl.uniform1i(markersPlanar, planar ? 1 : 0);
      const capacity = markersVertices.length / markerSlotFloats;
      const oldest = markersCount === capacity ? markersNext : 0;
      const first = Math.min(markersCount, capacity - oldest);
      // Preserve chronological submission so equal-depth newer samples win.
      gl.drawArrays(gl.TRIANGLES, oldest * 6, first * 6);
      if (first < markersCount) gl.drawArrays(gl.TRIANGLES, 0, (markersCount - first) * 6);
    },
    dispose(): void {
      if (markersProgram) deleteGeometryProgram(markersProgram);
      if (markersBuffer) gl.deleteBuffer(markersBuffer);
    },
  };
};
