import type { PaintFootprints } from './ribbon';
import { required, shapedColorFragment } from './renderer';
import type { GeometryContext } from './renderer';

const footprintsVertex = `
attribute vec3 corner;
attribute vec3 paintColor;
attribute vec2 paintLocal;
attribute float paintCircle;
attribute vec3 paintNormal;
uniform mat4 projection;
uniform mat3 normalProjection;
varying mediump vec3 surfaceNormal;
varying mediump vec2 local;
varying mediump vec3 color;
varying mediump float circle;
varying SURFACE_DEPTH_PRECISION float surfaceDepth;
void main() {
  local = paintLocal;
  color = paintColor;
  circle = paintCircle;
  surfaceNormal = normalProjection * paintNormal;
  gl_Position = projection * vec4(corner, 1.0);
  surfaceDepth = gl_Position.z;
}
`;

export const createPaintRenderer = ({ gl, bindGeometry, geometryProgram, applyLighting, deleteGeometryProgram }: GeometryContext) => {
  let footprintsProgram: WebGLProgram | undefined;
  let footprintsBuffer: WebGLBuffer | undefined;
  let footprintsNormalBuffer: WebGLBuffer | undefined;
  let footprintsProjection!: WebGLUniformLocation;
  let footprintsNormalProjection!: WebGLUniformLocation;
  let footprintsVertices: Float32Array | undefined;
  let footprintsNormals: Float32Array | undefined;
  let footprintsBufferCapacity = 0;
  let footprintsNormalBufferCapacity = 0;
  let footprintsRevision: number | undefined;

  return {
    drawPaintFootprints(geometry: PaintFootprints, projection: Float32Array): void {
      const capacity = geometry.vertices.length / 108;
      if (geometry.normals && geometry.normals.length !== capacity * 36) {
        throw new RangeError('WebGL paint normals must match world position storage');
      }
      if (!Number.isInteger(capacity) || !Number.isSafeInteger(geometry.count) || geometry.count < 0 || geometry.count > capacity) {
        throw new RangeError('WebGL paint footprints must contain a valid sample count');
      }
      const start = geometry.start ?? 0;
      if (!Number.isSafeInteger(start) || start < 0 || (capacity > 0 ? start >= capacity : start !== 0)) {
        throw new RangeError('WebGL paint footprint start sample must be within storage');
      }
      const dirtySlots = geometry.dirtySlots ?? (geometry.dirtySlot === undefined ? undefined :
        [geometry.dirtySlot, ...(geometry.dirtyPreviousSlot === undefined ? [] : [geometry.dirtyPreviousSlot])]);
      for (const slot of [geometry.dirtySlot, geometry.dirtyPreviousSlot, ...(geometry.dirtySlots ?? [])]) {
        if (slot !== undefined && (!Number.isSafeInteger(slot) || slot < 0 || slot >= capacity)) {
          throw new RangeError('WebGL paint footprint dirty sample must be within storage');
        }
      }
      if (geometry.count === 0) return;
      const changed = geometry.revision !== footprintsRevision;
      const fullUpload = !footprintsBuffer || footprintsVertices !== geometry.vertices || footprintsNormals !== geometry.normals || footprintsBufferCapacity !== geometry.vertices.length ||
        (changed && (dirtySlots === undefined || footprintsRevision === undefined || geometry.revision !== footprintsRevision + 1));
      const ranges: [number, number][] = [];
      if (fullUpload) {
        ranges.push([0, geometry.vertices.length]);
      } else if (changed && dirtySlots) {
        // Merge only physically adjacent slots. Ring wrap leaves two uploads,
        // avoiding a resubmission of the unchanged history between them.
        for (const slot of [...new Set(dirtySlots)].sort((a, b) => a - b)) {
          const previous = ranges[ranges.length - 1];
          if (previous && previous[1] === slot * 108) previous[1] = (slot + 1) * 108;
          else ranges.push([slot * 108, (slot + 1) * 108]);
        }
      }
      for (const [from, to] of ranges) {
        for (let index = from; index < to; index++) {
          const value = geometry.vertices[index];
          const channel = index % 9;
          if (!Number.isFinite(value) ||
              (channel >= 3 && channel <= 5 && (value < 0 || value > 1)) ||
              ((channel === 6 || channel === 7) && (value < -1 || value > 1)) ||
              (channel === 8 && value !== 0 && value !== 1)) {
            throw new RangeError('WebGL paint footprint vertices must contain finite positions, RGB in [0, 1], local coordinates in [-1, 1], and a circle flag of zero or one');
          }
        }
        if (geometry.normals) {
          for (let index = from / 3; index < to / 3; index++) {
            if (!Number.isFinite(geometry.normals[index])) {
              throw new RangeError('WebGL paint normals must be finite');
            }
          }
        }
      }
      if (!footprintsProgram) {
        try {
          footprintsProgram = geometryProgram(footprintsVertex, shapedColorFragment, ['corner', 'paintColor', 'paintLocal', 'paintCircle', 'paintNormal'], true);
          footprintsBuffer = required(gl.createBuffer(), 'paint footprints buffer');
          footprintsProjection = required(gl.getUniformLocation(footprintsProgram, 'projection'), 'paint footprints projection uniform');
          footprintsNormalProjection = required(gl.getUniformLocation(footprintsProgram, 'normalProjection'), 'paint normal projection uniform');
        } catch (error) {
          if (footprintsProgram) deleteGeometryProgram(footprintsProgram);
          if (footprintsBuffer) gl.deleteBuffer(footprintsBuffer);
          footprintsProgram = footprintsBuffer = undefined;
          throw error;
        }
      }
      bindGeometry();
      gl.bindBuffer(gl.ARRAY_BUFFER, footprintsBuffer!);
      const resized = footprintsBufferCapacity !== geometry.vertices.length;
      if (resized) {
        gl.bufferData(gl.ARRAY_BUFFER, geometry.vertices.byteLength, gl.DYNAMIC_DRAW);
        footprintsBufferCapacity = geometry.vertices.length;
      }
      for (const [from, to] of ranges) {
        gl.bufferSubData(gl.ARRAY_BUFFER, from * Float32Array.BYTES_PER_ELEMENT, geometry.vertices.subarray(from, to));
      }
      footprintsVertices = geometry.vertices;
      footprintsRevision = geometry.revision;
      const stride = 9 * Float32Array.BYTES_PER_ELEMENT;
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 3 * Float32Array.BYTES_PER_ELEMENT);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 2, gl.FLOAT, false, stride, 6 * Float32Array.BYTES_PER_ELEMENT);
      gl.enableVertexAttribArray(3);
      gl.vertexAttribPointer(3, 1, gl.FLOAT, false, stride, 8 * Float32Array.BYTES_PER_ELEMENT);
      if (geometry.normals) {
        const created = !footprintsNormalBuffer;
        if (created) footprintsNormalBuffer = required(gl.createBuffer(), 'paint normals buffer');
        gl.bindBuffer(gl.ARRAY_BUFFER, footprintsNormalBuffer!);
        if (footprintsNormalBufferCapacity !== geometry.normals.length || created) {
          gl.bufferData(gl.ARRAY_BUFFER, geometry.normals.byteLength, gl.DYNAMIC_DRAW);
          footprintsNormalBufferCapacity = geometry.normals.length;
        }
        for (const [from, to] of ranges) {
          gl.bufferSubData(gl.ARRAY_BUFFER, from / 3 * Float32Array.BYTES_PER_ELEMENT, geometry.normals.subarray(from / 3, to / 3));
        }
        gl.enableVertexAttribArray(4);
        gl.vertexAttribPointer(4, 3, gl.FLOAT, false, 0, 0);
      } else {
        gl.disableVertexAttribArray(4);
        gl.vertexAttrib3f(4, 0, 0, 0);
      }
      footprintsNormals = geometry.normals;
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
      gl.depthFunc(gl.LEQUAL);
      gl.useProgram(footprintsProgram!);
      applyLighting(footprintsProgram!);
      gl.uniformMatrix4fv(footprintsProjection, false, projection);
      // Remove orthographic zoom/aspect/depth scale from the camera rows.
      // View Z faces the camera, opposite the projection's clipping-depth axis.
      const normalProjection = new Float32Array(9);
      for (let row = 0; row < 3; row++) {
        const length = Math.hypot(projection[row], projection[row + 4], projection[row + 8]);
        for (let column = 0; column < 3; column++) {
          normalProjection[column * 3 + row] = length > 0
            ? projection[column * 4 + row] / length * (row === 2 ? -1 : 1)
            : row === column ? 1 : 0;
        }
      }
      gl.uniformMatrix3fv(footprintsNormalProjection, false, normalProjection);
      // Connectors and endpoint caps share chronological submission; interior
      // caps are degenerate, and newer equal-depth paint wins at crossings.
      const first = Math.min(geometry.count, capacity - start);
      gl.drawArrays(gl.TRIANGLES, start * 12, first * 12);
      if (first < geometry.count) gl.drawArrays(gl.TRIANGLES, 0, (geometry.count - first) * 12);
    },
    dispose(): void {
      if (footprintsProgram) deleteGeometryProgram(footprintsProgram);
      if (footprintsBuffer) gl.deleteBuffer(footprintsBuffer);
      if (footprintsNormalBuffer) gl.deleteBuffer(footprintsNormalBuffer);
    },
  };
};
