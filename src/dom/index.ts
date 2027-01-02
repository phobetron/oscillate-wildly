import type { Frame, Framing, MarkerScaleOptions, MotionSample, MotionSource, PlaybackOptions, Pose, RendererController, SampleOf } from '../core';
import { createController } from '../runtime';

/**
 * Elements used by {@link animateDom}.
 *
 * The viewport must establish the marker's containing block, for example:
 *
 * ```css
 * .motion-viewport { position: relative; }
 * .motion-marker { position: absolute; left: 0; top: 0; }
 * ```
 *
 * `animateDom` deliberately does not set these layout styles, viewport size, or
 * overflow. This lets the surrounding application control clipping and layout.
 */
export interface DomTargets {
  readonly viewport: HTMLElement;
  readonly marker: HTMLElement;
}

/** Receives each frame when a consumer replaces the default marker renderer. */
export type DomRender<Sample extends MotionSample> = (frame: Frame<Sample>, targets: DomTargets) => void;

export interface AnimateDomOptions<Sample extends MotionSample> extends PlaybackOptions {
  readonly framing?: Framing;
  readonly markerScale?: MarkerScaleOptions;
  /** Maps a model sample to the position and appearance used for display. */
  readonly mapSample?: (sample: Sample) => Pose;
  /** Replaces the default transform, scale, and opacity rendering completely. */
  readonly render?: DomRender<Sample>;
}

const required = <ElementType>(value: ElementType | null | undefined, name: string): ElementType => {
  if (value === null || value === undefined) {
    throw new TypeError(`animateDom requires a ${name} element`);
  }
  return value;
};

const translatedTransform = (
  x: number,
  y: number,
  markerScale: number | undefined,
  originalTransform: string,
): string => {
  const translation = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
  const scale = markerScale === undefined ? '' : ` scale(${markerScale})`;
  const preserved = originalTransform === '' ? '' : ` ${originalTransform}`;
  return `${translation}${scale}${preserved}`;
};

/**
 * Animates an existing marker inside an existing viewport.
 *
 * Coordinates come from the viewport's CSS-pixel rectangle and locate the
 * marker's center, including when its size changes.
 */
export function animateDom<S extends MotionSample, M extends MotionSource<S> = MotionSource<S>>(
  targets: DomTargets,
  motion: M,
  options?: AnimateDomOptions<SampleOf<M>>,
): RendererController;
export function animateDom<Sample extends MotionSample>(
  targets: DomTargets,
  motion: MotionSource<Sample>,
  options: AnimateDomOptions<Sample> = {},
): RendererController {
  const viewport = required(targets?.viewport, 'viewport');
  const marker = required(targets?.marker, 'marker');
  const originalTransform = marker.style.transform;
  const originalOpacity = marker.style.opacity;

  return createController({
    target: marker,
    resizeTarget: viewport,
    intersectionTarget: viewport,
    source: motion,
    measureViewport: () => {
      const rect = viewport.getBoundingClientRect();
      return { width: rect.width, height: rect.height };
    },
    render: (frame) => {
      if (options.render) {
        options.render(frame, { viewport, marker });
        return;
      }

      marker.style.transform = translatedTransform(
        frame.screen.x,
        frame.screen.y,
        frame.pose.scale,
        originalTransform,
      );
      marker.style.opacity = frame.pose.opacity === undefined
        ? originalOpacity
        : String(frame.pose.opacity);
    },
    framing: options.framing,
    markerScale: options.markerScale,
    mapSample: options.mapSample,
    autoplay: options.autoplay,
    fps: options.fps,
    offscreen: false,
    onDispose: () => {
      marker.style.transform = originalTransform;
      marker.style.opacity = originalOpacity;
    },
  });
}
