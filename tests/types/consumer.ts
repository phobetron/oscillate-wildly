// Type-checked with the project. Export inferred types to exercise declaration emission too.
import {
  animate, createHelixMotion, createLissajousMotion, createLorenzMotion, createRoseMotion,
  type AnalyticSample, type AnimationController, type Frame, type MotionSample, type MotionSource, type Point3D, type RendererController,
} from '../../src';
import { animateCanvas, renderCanvasMarker } from '../../src/canvas';
import { createCanvasPath } from '../../src/canvas/path';
import { animateDom, type DomTargets } from '../../src/dom';
import { animateSvg, type SvgTargets } from '../../src/svg';
import { createSvgStaticPath } from '../../src/svg/path';
import { animateWebGL, type WebGLController, type WebGLFrame } from '../../src/webgl';
import { animateWebGLPaint } from '../../src/webgl/paint';

const sources: MotionSource[] = [createHelixMotion(), createLorenzMotion()];
export const curves = sources.filter(motion => motion.kind === 'analytic');

export function narrow<S extends MotionSample>(source: MotionSource<S>) {
  if (source.kind === 'analytic') {
    const points = [0, 0.5, 1].map(source.at);
    const middle: ReturnType<typeof source.at> = points[1];
    const phase: number = middle.phase;
    return { source, phase };
  }
}

export function mount(
  canvas: HTMLCanvasElement, glCanvas: HTMLCanvasElement,
  dom: DomTargets, svg: SvgTargets, path: SVGPathElement, useHelix: boolean,
) {
  const helix = createHelixMotion();
  const motion = useHelix ? helix : createLorenzMotion();
  const curve = useHelix ? helix : createRoseMotion();
  const playback: AnimationController = animate(motion, sample => {
    const position: Point3D = sample;
    // @ts-expect-error Lorenz has no phase.
    const phase: number = sample.phase;
  });
  playback.dispose();
  animate<Point3D>(motion, sample => sample.z).dispose();
  animate(curve, sample => sample.phase).dispose();
  const drawPath = createCanvasPath(curve);
  const controller: RendererController = animateCanvas(canvas, curve, {
    markerScale: false,
    render(frame, ctx) {
      drawPath(frame, ctx);
      frame.projectSample(curve.at(0.5));
      renderCanvasMarker(frame, ctx);
    },
  });
  controller.setMarkerScale({ strength: 1.5, min: 0.5, max: 2 });
  controller.dispose();
  animateDom(dom, motion, { mapSample: s => ({ x: s.x, y: s.z }) }).dispose();
  animateSvg(svg, motion, { render: frame => frame.sample.z }).dispose();
  createSvgStaticPath({ viewport: svg.viewport, path, motion: curve, mapSample: s => ({ x: s.phase, y: s.z }) }).dispose();
  const webgl: WebGLController = animateWebGL(glCanvas, motion, { position: frame => frame.sample });
  webgl.dispose();
  animateWebGLPaint(glCanvas, motion, { marker: frame => ({ radius: Math.abs(frame.sample.z) }) }).dispose();
}

export function checkPathSamples(canvas: HTMLCanvasElement, svg: SvgTargets, path: SVGPathElement) {
  const helix = createHelixMotion();
  const withTangentOnlyAt = {
    ...helix,
    at: (phase: number) => ({ ...helix.at(phase), tangent: { x: 1, y: 0 } }),
  };
  animate(withTangentOnlyAt, sample => {
    // @ts-expect-error Playback calls sample(), which does not return tangent.
    sample.tangent.x;
  }).dispose();
  animateCanvas(canvas, withTangentOnlyAt, {
    mapSample: s => ({ x: s.angleRadians, y: s.z }),
    render: createCanvasPath(withTangentOnlyAt),
  }).dispose();
  createSvgStaticPath({
    viewport: svg.viewport, path, motion: withTangentOnlyAt,
    mapSample: sample => sample.tangent,
  }).dispose();
  const withTangentOnlyDuringPlayback = {
    ...helix,
    sample: (elapsed: number) => ({ ...helix.sample(elapsed), tangent: { x: 1, y: 0 } }),
  };
  const drawHelix = createCanvasPath(helix);
  const lissajous = createLissajousMotion();
  animateCanvas(canvas, lissajous, {
    mapSample: s => ({ x: s.xAngleRadians, y: s.yAngleRadians }),
    // @ts-expect-error A Lissajous projector cannot receive a Helix sample.
    render: drawHelix,
  }).dispose();
  animateCanvas(canvas, lissajous, {
    mapSample: s => ({ x: s.xAngleRadians, y: s.yAngleRadians }),
    // @ts-expect-error A Lissajous projector only accepts Lissajous samples.
    render: (frame: Frame<AnalyticSample>, context) => drawHelix(frame, context),
  }).dispose();
  animateWebGL(canvas, lissajous, {
    mapSample: s => ({ x: s.xAngleRadians, y: s.yAngleRadians }),
    // @ts-expect-error The WebGL frame also restricts projection to Lissajous samples.
    marker: (frame: WebGLFrame<AnalyticSample>) => ({ radius: frame.projectSample(helix.at(0)).x }),
  }).dispose();

  const mapSample = (sample: ReturnType<typeof withTangentOnlyDuringPlayback.sample>) => sample.tangent;
  animateCanvas(canvas, withTangentOnlyDuringPlayback, {
    mapSample,
    // @ts-expect-error The Canvas path supplies at() samples, which lack tangent.
    render: createCanvasPath(withTangentOnlyDuringPlayback),
  }).dispose();
  createSvgStaticPath({
    viewport: svg.viewport, path, motion: withTangentOnlyDuringPlayback,
    // @ts-expect-error The SVG path supplies at() samples, which lack tangent.
    mapSample,
  }).dispose();
}
