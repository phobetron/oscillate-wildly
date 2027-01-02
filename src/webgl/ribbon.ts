import type { Pose } from '../core/types';
import type { Point3D } from '../core/orthographic';

/** Chronological strip + cap slots, with only each stroke's start/end caps visible. */
export interface PaintFootprints {
  readonly vertices: Float32Array;
  /** Packed world-space XYZ normals, one per footprint vertex. */
  readonly normals: Float32Array;
  readonly count: number;
  readonly revision: number;
  /** Oldest physical slot. */
  readonly start: number;
  /** Distinct physical slots changed by the latest deposit. */
  readonly dirtySlots: readonly number[];
}

interface BrushFootprint {
  readonly shape: 'circle' | 'square';
  readonly axisX: Point3D;
  readonly axisY: Point3D;
  readonly preserveViewPlane?: boolean;
}

export interface PaintBrush {
  readonly full: boolean;
  readonly footprints: PaintFootprints;
  add(pose: Pose, elapsedSeconds: number, width: number, side: Point3D, color: Vector, footprint: BrushFootprint): void;
  breakStroke(): void;
  clear(): void;
}

type Vector = readonly [number, number, number];
type Edges = readonly [Vector, Vector];
interface FootprintCap {
  axes: Edges;
  circle: number;
  preserveViewPlane?: boolean;
}
interface Endpoint {
  point: Vector;
  edges?: Edges;
  width: number;
  color: Vector;
}

const edgesFor = (point: Vector, side: Vector, width: number): Edges => {
  const half = width / 2;
  return [[point[0] - side[0] * half, point[1] - side[1] * half, point[2] - side[2] * half],
    [point[0] + side[0] * half, point[1] + side[1] * half, point[2] + side[2] * half]];
};
const equal = (a: Vector, b: Vector): boolean => a.every((value, index) => value === b[index]);
const cross = (a: Vector, b: Vector): Vector => [a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v: Vector): Vector | undefined => {
  const scale = Math.max(...v.map(Math.abs));
  if (scale === 0 || !Number.isFinite(scale)) return undefined;
  const scaled: Vector = [v[0] / scale, v[1] / scale, v[2] / scale];
  const length = Math.hypot(...scaled);
  return [scaled[0] / length, scaled[1] / length, scaled[2] / length];
};
const planeNormal = (x: Vector, y: Vector): Vector | undefined => {
  const a = unit(x);
  const b = unit(y);
  return a && b ? unit(cross(a, b)) : undefined;
};
const triangleNormal = (vertices: Float32Array, offset: number): Vector | undefined => {
  const stride = 9;
  const a: Vector = [vertices[offset + stride] - vertices[offset], vertices[offset + stride + 1] - vertices[offset + 1],
    vertices[offset + stride + 2] - vertices[offset + 2]];
  const b: Vector = [vertices[offset + stride * 2] - vertices[offset], vertices[offset + stride * 2 + 1] - vertices[offset + 1],
    vertices[offset + stride * 2 + 2] - vertices[offset + 2]];
  return planeNormal(a, b);
};
const alignAxes = (x: Vector, y: Vector, target?: Vector): Edges => {
  const old = planeNormal(x, y);
  if (!old || !target) return [x, y];
  let dot = old[0] * target[0] + old[1] * target[1] + old[2] * target[2];
  if (dot < 0) {
    target = [-target[0], -target[1], -target[2]];
    dot = -dot;
  }
  const k = cross(old, target);
  const rotate = (v: Vector): Vector => {
    const kv = cross(k, v);
    const kkv = cross(k, kv);
    return [v[0] + kv[0] + kkv[0] / (1 + dot), v[1] + kv[1] + kkv[1] / (1 + dot),
      v[2] + kv[2] + kkv[2] / (1 + dot)];
  };
  return [rotate(x), rotate(y)];
};

const captureCap = ({ axisX, axisY, shape, preserveViewPlane }: BrushFootprint): FootprintCap => ({
  axes: [[axisX.x, axisX.y, axisX.z], [axisY.x, axisY.y, axisY.z]],
  circle: shape === 'square' ? 0 : 1,
  preserveViewPlane,
});

const writeFootprintCap = (footprintVertices: Float32Array, slot: number, point: Vector, color: Vector,
  cap: FootprintCap, triangleOffset?: number): void => {
  // In a flat view, hidden-axis motion must not narrow the visible footprint.
  const axes = cap.preserveViewPlane || triangleOffset === undefined ? cap.axes
    : alignAxes(cap.axes[0], cap.axes[1], triangleNormal(footprintVertices, triangleOffset));
  const corners = [[-1, -1], [1, -1], [-1, 1], [-1, 1], [1, -1], [1, 1]];
  corners.forEach(([x, y], index) => {
    footprintVertices.set([
      point[0] + x * axes[0][0] + y * axes[1][0],
      point[1] + x * axes[0][1] + y * axes[1][1],
      point[2] + x * axes[0][2] + y * axes[1][2],
      ...color, x, y, cap.circle,
    ], slot * 108 + 54 + index * 9);
  });
};

const collapseFootprint = (vertices: Float32Array, slot: number, sample: Endpoint, offset: number): void => {
  for (let index = 0; index < 6; index += 1) {
    vertices.set([...sample.point, ...sample.color, 0, 0, 0], slot * 108 + offset + index * 9);
  }
};

const writeFootprintStrip = (vertices: Float32Array, slot: number, from: Edges, to: Edges,
  fromColor: Vector, toColor: Vector): void => {
  const corners = [from[0], from[1], to[0], from[1], to[1], to[0]];
  for (let index = 0; index < 6; index += 1) {
    const color = index === 0 || index === 1 || index === 3 ? fromColor : toColor;
    vertices.set([...corners[index], ...color, 0, 0, 0], slot * 108 + index * 9);
  }
};

// Connectivity is explicit: coincident vertices in separate strokes never share normals.
interface NormalSample {
  previous?: number;
  next?: number;
  corners?: readonly [Vector, Vector, Vector, Vector];
  fallback: Vector;
}
const addVectors = (a: Vector, b: Vector): Vector => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const areaNormal = (vertices: Float32Array, offset: number): Vector => cross(
  [vertices[offset + 9] - vertices[offset], vertices[offset + 10] - vertices[offset + 1],
    vertices[offset + 11] - vertices[offset + 2]],
  [vertices[offset + 18] - vertices[offset], vertices[offset + 19] - vertices[offset + 1],
    vertices[offset + 20] - vertices[offset + 2]],
);
const createFootprintNormals = () => {
  let buffer = new Float32Array(0);
  let positions: Float32Array = new Float32Array(0);
  const samples = new Map<number, NormalSample>();
  const corner = (slot: number, index: number): Vector => {
    const sample = samples.get(slot)!;
    const own = sample.corners?.[index] ?? [0, 0, 0];
    const neighbor = samples.get((index < 2 ? sample.previous : sample.next) ?? -1);
    const other = neighbor?.corners?.[index < 2 ? index + 2 : index - 2] ?? [0, 0, 0];
    // Both copies use the same chronological order, including the fallback
    // when opposing faces cancel. Preserve winding through bends above 90 degrees.
    const earlier = index < 2 ? other : own;
    const later = index < 2 ? own : other;
    return unit(addVectors(earlier, later))
      ?? unit(earlier) ?? unit(later) ?? (index < 2 ? neighbor?.fallback ?? sample.fallback : sample.fallback);
  };
  const refresh = (slot: number, mark: (slot: number) => void): void => {
    const sample = samples.get(slot);
    if (!sample) return;
    if (!sample.corners) sample.fallback = unit(areaNormal(positions, slot * 108 + 54)) ?? sample.fallback;
    const corners = [0, 1, 2, 3].map((index) => corner(slot, index));
    [0, 1, 2, 1, 3, 2].forEach((index, vertex) => buffer.set(corners[index], slot * 36 + vertex * 3));
    const next = sample.next === undefined ? undefined : samples.get(sample.next);
    const endpointSlot = sample.corners ? slot : next?.corners ? sample.next : undefined;
    const endpointIndices = sample.corners ? [2, 3] : [0, 1];
    const endpointNormals = endpointSlot === undefined ? undefined
      : endpointIndices.map((index) => corner(endpointSlot, index));
    const edgeOffset = endpointSlot === undefined ? undefined
      : endpointSlot * 108 + (sample.corners ? 18 : 0);
    const otherEdgeOffset = endpointSlot === undefined ? undefined
      : endpointSlot * 108 + (sample.corners ? 36 : 9);
    for (let vertex = 6; vertex < 12; vertex += 1) {
      let normal = sample.fallback;
      if (endpointNormals && edgeOffset !== undefined && otherEdgeOffset !== undefined) {
        const edge = [0, 1, 2].map((axis) => positions[otherEdgeOffset + axis] - positions[edgeOffset + axis]);
        const squaredLength = edge.reduce((sum, value) => sum + value * value, 0);
        const projection = edge.reduce((sum, value, axis) => sum
          + value * (positions[slot * 108 + vertex * 9 + axis] - positions[edgeOffset + axis]), 0);
        const t = squaredLength > 0 ? Math.max(0, Math.min(1, projection / squaredLength)) : 0.5;
        const [a, b] = endpointNormals;
        normal = unit([a[0] * (1 - t) + b[0] * t, a[1] * (1 - t) + b[1] * t,
          a[2] * (1 - t) + b[2] * t]) ?? sample.fallback;
      }
      buffer.set(normal, slot * 36 + vertex * 3);
    }
    mark(slot);
  };
  return {
    get buffer() { return buffer; },
    clear() { samples.clear(); },
    add(vertices: Float32Array, slot: number, previous: number | undefined, mark: (slot: number) => void) {
      positions = vertices;
      if (buffer.length !== vertices.length / 3) {
        const grown = new Float32Array(vertices.length / 3);
        grown.set(buffer);
        buffer = grown;
      }
      const fallback = unit(areaNormal(vertices, slot * 108 + 54)) ?? [0, 0, 1];
      const sample: NormalSample = { previous, fallback };
      if (previous !== undefined) {
        const a = areaNormal(vertices, slot * 108);
        const b = areaNormal(vertices, slot * 108 + 27);
        sample.corners = [a, addVectors(a, b), addVectors(a, b), b];
      }
      if (previous !== undefined) samples.get(previous)!.next = slot;
      samples.set(slot, sample);
      refresh(slot, mark);
      if (previous !== undefined) refresh(previous, mark);
    },
    exposeTail(slot: number, mark: (slot: number) => void) {
      const sample = samples.get(slot)!;
      sample.previous = undefined;
      sample.corners = undefined;
      refresh(slot, mark);
      if (sample.next !== undefined) refresh(sample.next, mark);
    },
  };
};

const validateDeposit = (pose: Pose, elapsedSeconds: number, width: number, direction: Point3D,
  color: Vector, footprint: BrushFootprint): { point: Vector; normalized: Vector } => {
  const point: Vector = [pose.x, pose.y, pose.z ?? 0];
  if (!point.every(Number.isFinite)) throw new RangeError('pose coordinates must be finite');
  if (!Number.isFinite(elapsedSeconds)) throw new RangeError('elapsedSeconds must be finite');
  if (!Number.isFinite(width) || width < 0) throw new RangeError('width must be finite and nonnegative');
  if (color.length !== 3 || !color.every((value) => Number.isFinite(value) && value >= 0 && value <= 1)) {
    throw new RangeError('color must contain three finite RGB channels between zero and one');
  }
  const side: Vector = [direction.x, direction.y, direction.z];
  if (!side.every(Number.isFinite)) throw new RangeError('side coordinates must be finite');
  // Scale first so even subnormal or very large finite directions normalize safely.
  const scale = Math.max(...side.map(Math.abs));
  if (scale === 0) throw new RangeError('side must be nonzero');
  const scaled: Vector = [side[0] / scale, side[1] / scale, side[2] / scale];
  const length = Math.hypot(...scaled);
  const normalized: Vector = [scaled[0] / length, scaled[1] / length, scaled[2] / length];
  if (footprint.shape !== 'circle' && footprint.shape !== 'square') {
    throw new RangeError('footprint shape must be circle or square');
  }
  const axes = [footprint.axisX, footprint.axisY].map((axis): Vector => [axis.x, axis.y, axis.z]);
  const scaledAxes = axes.map((axis): Vector => {
    if (!axis.every(Number.isFinite)) throw new RangeError('footprint axes must be finite');
    const axisScale = Math.max(...axis.map(Math.abs));
    if (axisScale === 0) throw new RangeError('footprint axes must be nonzero');
    return [axis[0] / axisScale, axis[1] / axisScale, axis[2] / axisScale];
  });
  const [x, y] = scaledAxes;
  if (Math.hypot(x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2],
    x[0] * y[1] - x[1] * y[0]) === 0) {
    throw new RangeError('footprint axes must span a plane');
  }
  return { point, normalized };
};

/** Deposits a frozen ribbon body with moving end caps until its sample budget is full. */
export const createRibbonBrush = (maxSamples = 12000): PaintBrush => {
  if (!Number.isSafeInteger(maxSamples) || maxSamples < 1) {
    throw new RangeError('maxSamples must be a positive safe integer');
  }
  let vertices = new Float32Array(0);
  const normals = createFootprintNormals();
  let count = 0;
  let revision = 0;
  let dirtySlots: number[] = [];
  let endpoint: Endpoint | undefined;
  let elapsed: number | undefined;
  let strokeStart: FootprintCap | undefined;
  const breakStroke = (): void => {
    endpoint = undefined;
    strokeStart = undefined;
  };
  const footprints: PaintFootprints = {
    get vertices() { return vertices; },
    get normals() { return normals.buffer; },
    get count() { return count; },
    get revision() { return revision; },
    start: 0,
    get dirtySlots() { return dirtySlots; },
  };

  return {
    get full() { return count === maxSamples; },
    footprints,
    breakStroke,
    clear() {
      count = 0;
      breakStroke();
      elapsed = undefined;
      dirtySlots = [];
      normals.clear();
      revision += 1;
    },
    add(pose, elapsedSeconds, width, direction, color, footprint) {
      const { point, normalized } = validateDeposit(pose, elapsedSeconds, width, direction, color, footprint);

      if (count === maxSamples || elapsedSeconds === elapsed) return;
      elapsed = elapsedSeconds;
      if (width === 0) {
        breakStroke();
        return;
      }
      if (endpoint && equal(endpoint.point, point)) return;
      const slot = count;
      if (vertices.length / 108 <= slot) {
        const capacity = Math.min(maxSamples, Math.max(slot + 1, vertices.length / 108 * 2, 1));
        const grown = new Float32Array(capacity * 108);
        grown.set(vertices);
        vertices = grown;
      }
      const sample: Endpoint = { point, width, color: [color[0], color[1], color[2]] };
      const cap = captureCap(footprint);
      const previous = endpoint ? slot - 1 : undefined;
      // Submit each connector immediately before its cap so later paint wins
      // at equal-depth crossings.
      if (endpoint && previous !== undefined) {
        // Use the first segment to orient its starting edges at the original width.
        const from = endpoint.edges ?? edgesFor(endpoint.point, normalized, endpoint.width);
        sample.edges = edgesFor(point, normalized, width);
        writeFootprintStrip(vertices, slot, from, sample.edges, endpoint.color, color);
        if (strokeStart) {
          writeFootprintCap(vertices, previous, endpoint.point, endpoint.color, strokeStart, slot * 108);
          strokeStart = undefined;
        } else {
          collapseFootprint(vertices, previous, endpoint, 54);
        }
      } else {
        collapseFootprint(vertices, slot, sample, 0);
        strokeStart = cap;
      }
      writeFootprintCap(vertices, slot, point, color, cap, previous === undefined ? undefined : slot * 108 + 27);
      dirtySlots = [];
      normals.add(vertices, slot, previous, (changed) => { dirtySlots.push(changed); });
      endpoint = sample;
      count += 1;
      revision += 1;
    },
  };
};

interface TrimmingSample extends Endpoint, FootprintCap {
  hasIncoming: boolean;
}

/** Retains the newest deposits in stable physical slots, drawn starting at footprints.start. */
export const createTrimmingPaintBrush = (maxSamples = 12000): PaintBrush => {
  if (!Number.isSafeInteger(maxSamples) || maxSamples < 1) {
    throw new RangeError('maxSamples must be a positive safe integer');
  }
  let vertices = new Float32Array(0);
  const samples: TrimmingSample[] = [];
  const footprintNormals = createFootprintNormals();
  let count = 0;
  let start = 0;
  let revision = 0;
  let dirtySlots: number[] = [];
  let elapsed: number | undefined;
  let endpoint: TrimmingSample | undefined;
  let headSlot: number | undefined;
  const mark = (slot: number): void => {
    if (!dirtySlots.includes(slot)) dirtySlots.push(slot);
  };
  const cap = (slot: number, triangleOffset?: number): void => {
    const sample = samples[slot];
    writeFootprintCap(vertices, slot, sample.point, sample.color, sample, triangleOffset);
    mark(slot);
  };
  const breakStroke = (): void => { endpoint = undefined; headSlot = undefined; };
  const footprints: PaintFootprints = {
    get vertices() { return vertices; },
    get normals() { return footprintNormals.buffer; },
    get count() { return count; },
    get start() { return start; },
    get revision() { return revision; },
    get dirtySlots() { return dirtySlots; },
  };
  return {
    get full() { return count === maxSamples; },
    footprints,
    breakStroke,
    clear() {
      count = 0;
      start = 0;
      revision += 1;
      dirtySlots = [];
      elapsed = undefined;
      samples.length = 0;
      footprintNormals.clear();
      breakStroke();
    },
    add(pose, elapsedSeconds, width, direction, color, footprint) {
      const { point, normalized } = validateDeposit(pose, elapsedSeconds, width, direction, color, footprint);
      if (elapsedSeconds === elapsed) return;
      elapsed = elapsedSeconds;
      if (width === 0) { breakStroke(); return; }
      if (endpoint && equal(endpoint.point, point)) return;
      const slot = count === maxSamples ? start : count;
      const overwriting = count === maxSamples;
      const previous = endpoint;
      const previousSlot = headSlot;
      const to = edgesFor(point, normalized, width);
      const sample: TrimmingSample = {
        point, color: [color[0], color[1], color[2]], width,
        edges: previous ? to : undefined, ...captureCap(footprint),
        hasIncoming: previous !== undefined && maxSamples > 1,
      };
      if (!overwriting) {
        if (vertices.length / 108 <= slot) {
          const capacity = Math.min(maxSamples, Math.max(slot + 1, vertices.length / 108 * 2, 1));
          const grown = new Float32Array(capacity * 108);
          grown.set(vertices);
          vertices = grown;
        }
        count += 1;
      } else {
        start = (start + 1) % maxSamples;
      }
      dirtySlots = [slot];
      samples[slot] = sample;
      if (sample.hasIncoming && previous) {
        const from = previous.edges ?? edgesFor(previous.point, normalized, previous.width);
        writeFootprintStrip(vertices, slot, from, to, previous.color, sample.color);
      } else {
        collapseFootprint(vertices, slot, sample, 0);
      }
      cap(slot, sample.hasIncoming ? slot * 108 + 27 : undefined);
      if (overwriting && maxSamples > 1 && samples[start].hasIncoming) {
        const tail = samples[start];
        tail.hasIncoming = false;
        collapseFootprint(vertices, start, tail, 0);
        const next = (start + 1) % maxSamples;
        cap(start, samples[next].hasIncoming ? next * 108 : undefined);
      }
      if (previous && previousSlot !== undefined && previousSlot !== slot) {
        if (!previous.hasIncoming) {
          // Both a stroke start and a newly exposed archive tail keep their cap.
          cap(previousSlot, slot * 108);
        } else {
          collapseFootprint(vertices, previousSlot, previous, 54);
          mark(previousSlot);
        }
      }
      footprintNormals.add(vertices, slot, sample.hasIncoming ? previousSlot : undefined, mark);
      if (overwriting && maxSamples > 1) footprintNormals.exposeTail(start, mark);
      endpoint = sample;
      headSlot = slot;
      revision += 1;
    },
  };
};
