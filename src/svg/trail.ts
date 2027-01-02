import type { Frame, MotionSample, Pose } from '../core';
import { createTrailHistory } from '../runtime/trail';
import { cssPointToSvgPoint, svgPathData } from './coordinates';

export interface SvgTrailOptions {
  /** SVG element whose rendered coordinate system is used by `path`. */
  readonly viewport: SVGSVGElement;
  /** A consumer-created path. Its `d` attribute is restored on disposal. */
  readonly path: SVGPathElement;
  /** Maximum retained samples. Must be a positive safe integer. Defaults to 128. */
  readonly maxSamples?: number;
}

export interface SvgTrail<Sample extends MotionSample = MotionSample> {
  render<S extends Sample>(frame: Frame<S>): void;
  clear(): void;
  dispose(): void;
}

/**
 * Maintains a bounded history of rendered positions in a consumer-supplied
 * SVG path. Samples stay in world space so a later viewport or framing change
 * reprojects the entire retained trail consistently.
 */
export const createSvgTrail = <Sample extends MotionSample>(options: SvgTrailOptions): SvgTrail<Sample> => {
  const { viewport, path } = options;
  const history = createTrailHistory<Pose>(options.maxSamples);
  const initialPath = path.getAttribute('d');
  let disposed = false;

  const write = (frame: Pick<Frame<Sample>, 'project'>): void => {
    const subpaths = history.segments().map((samples) => svgPathData(
      samples.map((pose) => cssPointToSvgPoint(viewport, frame.project(pose), path)),
    ));
    path.setAttribute('d', subpaths.join(' '));
  };

  return {
    render(frame): void {
      if (disposed) return;
      history.add({ ...frame.pose }, frame.elapsedSeconds, frame.pathSegment);
      write(frame);
    },
    clear(): void {
      if (disposed) return;
      history.clear();
      path.setAttribute('d', '');
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      if (initialPath === null) path.removeAttribute('d');
      else path.setAttribute('d', initialPath);
    },
  };
};
