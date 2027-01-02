import type { Frame, Framing, MarkerScaleOptions, MotionSample, MotionSource, PlaybackOptions, Pose, RendererController, SampleOf, Viewport } from '../core';
import { createController } from '../runtime';
import { cssPointToSvgPoint, measureSvgViewport } from './coordinates';

export interface SvgTargets {
  /** Existing SVG element. The adapter never changes its dimensions or viewBox. */
  readonly viewport: SVGSVGElement;
  /** Existing consumer-styled graphics element to position. */
  readonly marker: SVGGraphicsElement;
}

/** Backward-compatible descriptive name for the SVG target pair. */
export type SvgAnimationElements = SvgTargets;

export type SvgRender<Sample extends MotionSample> = (frame: Frame<Sample>, targets: SvgTargets) => void;

export interface AnimateSvgOptions<Sample extends MotionSample> extends PlaybackOptions {
  readonly framing?: Framing;
  readonly markerScale?: MarkerScaleOptions;
  /** Maps a model sample to the position and appearance used for display. */
  readonly mapSample?: (sample: Sample) => Pose;
  /** Defaults to false so SVG animations continue when scrolled outside the viewport. */
  readonly offscreen?: boolean;
  /** Replaces the default marker transform renderer entirely. */
  readonly render?: SvgRender<Sample>;
  readonly onReset?: () => void;
  readonly onDispose?: () => void;
}

const restoreAttribute = (element: Element, name: string, value: string | null): void => {
  if (value === null) element.removeAttribute(name);
  else element.setAttribute(name, value);
};

interface MarkerAttributes {
  readonly transform: string | null;
  readonly opacity: string | null;
}

const markerAttributes = new WeakMap<SVGGraphicsElement, MarkerAttributes>();

const attributesFor = (marker: SVGGraphicsElement): MarkerAttributes => {
  let attributes = markerAttributes.get(marker);
  if (!attributes) {
    attributes = { transform: marker.getAttribute('transform'), opacity: marker.getAttribute('opacity') };
    markerAttributes.set(marker, attributes);
  }
  return attributes;
};

/**
 * Renders the standard SVG marker transform. It can be composed in a custom
 * render hook after helpers such as `createSvgTrail` without duplicating the
 * CSS-pixel to SVG-coordinate conversion or scale/opacity behavior.
 */
export const renderSvgMarker = <Sample extends MotionSample>(frame: Frame<Sample>, elements: SvgTargets): void => {
  const { viewport, marker } = elements;
  const attributes = attributesFor(marker);
  const point = cssPointToSvgPoint(viewport, frame.screen, marker);
  const scale = frame.pose.scale ?? 1;
  const original = attributes.transform ? ` ${attributes.transform}` : '';
  marker.setAttribute('transform', `translate(${point.x} ${point.y}) scale(${scale})${original}`);
  if (frame.pose.opacity === undefined) restoreAttribute(marker, 'opacity', attributes.opacity);
  else marker.setAttribute('opacity', String(frame.pose.opacity));
};

/**
 * Animates a consumer-owned SVG marker using the runtime controller. Positions
 * are projected in local CSS pixels, then converted through viewBox and
 * preserveAspectRatio without changing consumer SVG geometry or CSS.
 */
export function animateSvg<S extends MotionSample, M extends MotionSource<S> = MotionSource<S>>(
  targets: SvgTargets,
  motion: M,
  options?: AnimateSvgOptions<SampleOf<M>>,
): RendererController;
export function animateSvg<Sample extends MotionSample>(
  elements: SvgTargets,
  motion: MotionSource<Sample>,
  options: AnimateSvgOptions<Sample> = {},
): RendererController {
  const { viewport, marker } = elements;
  if (!viewport || !marker) throw new TypeError('animateSvg requires existing viewport and marker elements');

  const originalAttributes = attributesFor(marker);
  let restored = false;

  const restore = (): void => {
    if (restored) return;
    restored = true;
    restoreAttribute(marker, 'transform', originalAttributes.transform);
    restoreAttribute(marker, 'opacity', originalAttributes.opacity);
    markerAttributes.delete(marker);
  };

  const defaultRender = (frame: Frame<Sample>): void => renderSvgMarker(frame, elements);

  const measureViewport = (): Viewport => {
    return measureSvgViewport(viewport);
  };

  return createController({
    target: marker,
    resizeTarget: viewport,
    intersectionTarget: viewport,
    source: motion,
    measureViewport,
    render: options.render
      ? (frame) => options.render?.(frame, elements)
      : defaultRender,
    framing: options.framing,
    markerScale: options.markerScale,
    mapSample: options.mapSample,
    autoplay: options.autoplay,
    fps: options.fps,
    offscreen: options.offscreen ?? false,
    onReset: options.onReset,
    onDispose: () => {
      restore();
      options.onDispose?.();
    },
  });
}
