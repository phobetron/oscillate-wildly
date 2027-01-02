import {
  createDuffingMotion,
  createEllipseMotion,
  createHelixMotion,
  createLissajousMotion,
  createLorenzMotion,
  createRoseMotion,
  createVanderPolMotion,
  validateOrthographicCamera,
  type AnalyticMotionOptions,
  type Bounds,
  type DuffingSample,
  type FrameFit,
  type Framing,
  type MotionSample,
  type MotionSource,
  type MarkerScaleOptions,
  type OrthographicCamera,
  type Point3D,
  type RendererController,
} from '../src';
import { animateCanvas, renderCanvasMarker } from '../src/canvas';
import { createCanvasPath } from '../src/canvas/path';
import { createCanvasTrail } from '../src/canvas/trail';
import { animateDom } from '../src/dom';
import { animateSvg, renderSvgMarker } from '../src/svg';
import { createSvgStaticPath, type SvgStaticPath } from '../src/svg/path';
import { createSvgTrail } from '../src/svg/trail';
import { animateWebGL, type WebGLController, type WebGLFrame, type WebGLMarkerOptions } from '../src/webgl';
import { orbitCamera } from './orbitCamera';

import { clearFieldError, setFieldError } from './ui/fields';
import { syncRanges } from './ui/slider';
import { bindHeader } from './header/navigation';
import { bindUI } from './ui';
import './styles.css';

type MotionName = 'ellipse' | 'rose' | 'lissajous' | 'helix' | 'vander-pol' | 'duffing' | 'lorenz';
type AnalyticMotionName = 'ellipse' | 'rose' | 'lissajous' | 'helix';
type InclinedMotionName = 'ellipse' | 'rose' | 'vander-pol';
type Direction = NonNullable<AnalyticMotionOptions['direction']>;
type RendererName = 'canvas' | 'webgl' | 'dom' | 'svg';
type Parameter = {
  key: string; label: string; value?: number; step?: number; min?: number; max?: number;
  minExclusive?: boolean; nonzero?: boolean; description?: string;
};
const positiveRange = { min: 0, minExclusive: true } as const;
const runawayLimitParameter: Parameter = {
  key: 'runawayLimit', label: 'Runaway state limit', value: 1_000_000, ...positiveRange,
  description: "Reset the motion if any model state's absolute value exceeds this limit.",
};
const phaseParameter: Parameter = {
  key: 'phase', label: 'Initial phase', min: 0, max: 1,
  description: 'Leave blank to use 0 in Forward or 1 in Reverse.',
};
const inclinationParameter: Parameter = {
  key: 'inclinationDegrees', label: 'Inclination (degrees)', value: 0,
  description: 'Tilt the motion around the horizontal X axis. From the front, ±90° is edge-on.',
};
const ellipseGeometry = { radiusX: 1, radiusY: 1 };
const helixGeometry = { radius: 1, length: 2, turns: 4 };
const isAnalyticMotion = (name: MotionName): name is AnalyticMotionName =>
  name === 'ellipse' || name === 'rose' || name === 'lissajous' || name === 'helix';

const parameterDefinitions: Record<MotionName, readonly Parameter[]> = {
  ellipse: [
    { key: 'periodSeconds', label: 'Period (seconds)', value: 15, ...positiveRange },
    { key: 'radiusX', label: 'Horizontal radius', value: ellipseGeometry.radiusX, ...positiveRange },
    { key: 'radiusY', label: 'Vertical radius', value: ellipseGeometry.radiusY, ...positiveRange },
    inclinationParameter,
  ],
  rose: [
    { key: 'periodSeconds', label: 'Period (seconds)', value: 15 * Math.PI, ...positiveRange },
    inclinationParameter,
  ],
  lissajous: [
    { key: 'periodSeconds', label: 'Period (seconds)', value: 60, ...positiveRange },
    { key: 'cyclesX', label: 'Horizontal cycles', value: 5, min: 1, max: Number.MAX_SAFE_INTEGER, step: 1 },
    { key: 'cyclesY', label: 'Vertical cycles', value: 4, min: 1, max: Number.MAX_SAFE_INTEGER, step: 1 },
    { key: 'cyclesZ', label: 'Z cycles', value: 3, min: 1, max: Number.MAX_SAFE_INTEGER, step: 1 },
  ],
  helix: [
    { key: 'periodSeconds', label: 'Period (seconds)', value: 12, ...positiveRange },
    { key: 'radius', label: 'Radius', value: helixGeometry.radius, ...positiveRange },
    { key: 'length', label: 'Length', value: helixGeometry.length, ...positiveRange },
    { key: 'turns', label: 'Turns', value: helixGeometry.turns, nonzero: true, description: 'The sign sets the winding direction.' },
  ],
  'vander-pol': [
    { key: 'mu', label: 'Nonlinearity μ', value: 1 },
    { key: 'timeScale', label: 'Playback speed', value: 2.4, ...positiveRange },
    { key: 'initialX', label: 'Initial X', value: 1 },
    { key: 'initialY', label: 'Initial velocity', value: 1 },
    inclinationParameter,
    runawayLimitParameter,
  ],
  duffing: [
    { key: 'damping', label: 'Damping', value: 0.25 },
    { key: 'forcing', label: 'Forcing', value: 0.3 },
    { key: 'angularFrequency', label: 'Angular frequency', value: 1 },
    { key: 'timeScale', label: 'Playback speed', value: 2.4, ...positiveRange },
    { key: 'initialX', label: 'Initial X', value: 0.2 },
    { key: 'initialY', label: 'Initial Y', value: -0.3 },
    runawayLimitParameter,
  ],
  lorenz: [
    { key: 'sigma', label: 'Sigma σ', value: 10 },
    { key: 'rho', label: 'Rho ρ', value: 28 },
    { key: 'beta', label: 'Beta β', value: 8 / 3 },
    { key: 'timeScale', label: 'Playback speed', value: 0.24, ...positiveRange },
    { key: 'initialX', label: 'Initial X', value: 18.89688574723792 },
    { key: 'initialY', label: 'Initial Y', value: 2.799477162418296 },
    { key: 'initialZ', label: 'Initial Z', value: 53.555488125917094 },
    runawayLimitParameter,
  ],
};

const required = <ElementType extends Element>(selector: string): ElementType => {
  const element = document.querySelector<ElementType>(selector);
  if (!element) throw new Error(`Missing ${selector}`);
  return element;
};

bindHeader();
bindUI();

const motionSelect = required<HTMLSelectElement>('#motion');
const rendererNames: readonly RendererName[] = ['webgl', 'canvas', 'dom', 'svg'];
let selectedRenderer: RendererName = 'webgl';
const motionOptions = Array.from(motionSelect.options).sort((a, b) => a.text.localeCompare(b.text));
let hasExplicitMotion = false;

const renderMotionOptions = (preferred?: MotionName): void => {
  motionSelect.replaceChildren();
  if (selectedRenderer === 'webgl') {
    for (const [label, isPhaseSpace] of [['True 3D', false], ['Phase space', true]] as const) {
      const group = document.createElement('optgroup');
      group.label = label;
      group.append(...motionOptions.filter((option) => (option.value === 'duffing') === isPhaseSpace));
      motionSelect.append(group);
    }
  } else {
    motionSelect.append(...motionOptions);
  }
  motionSelect.value = preferred ?? (selectedRenderer === 'webgl' ? 'helix' : motionSelect.options[0].value);
};

const rendererTabs = Array.from(document.querySelectorAll<HTMLButtonElement>('[role=tab][data-renderer]'));
const rendererPanels = rendererNames.map((name) => required<HTMLElement>(`#panel-${name}`));
const tablist = required<HTMLElement>('[role=tablist]');
const librarySettings = required<HTMLElement>('#library-settings');
const previewControls = required<HTMLElement>('#preview-controls');
const historyConfig = required<HTMLDetailsElement>('#history-config');
const cameraConfig = required<HTMLDetailsElement>('#camera-config');
const shadingConfig = required<HTMLDetailsElement>('#shading-config');
const pathControl = required<HTMLElement>('#path-control');
const cameraPresetControl = required<HTMLElement>('#camera-preset-control');
const fitSelect = required<HTMLSelectElement>('#fit');
const zoomInput = required<HTMLInputElement>('#zoom');
const zoomValue = required<HTMLOutputElement>('#zoom-value');
const offsetXInput = required<HTMLInputElement>('#offset-x');
const offsetYInput = required<HTMLInputElement>('#offset-y');
const offsetXValue = required<HTMLOutputElement>('#offset-x-value');
const offsetYValue = required<HTMLOutputElement>('#offset-y-value');
const overflowSelect = required<HTMLSelectElement>('#overflow');
const overflowNote = required<HTMLElement>('#overflow-note');
const colorInput = required<HTMLInputElement>('#marker-color');
const themeMarkerColor = () => getComputedStyle(document.documentElement).getPropertyValue('--brand').trim();
let useThemeColor = true;
colorInput.value = themeMarkerColor();
const sizeInput = required<HTMLInputElement>('#marker-size');
const sizeValue = required<HTMLOutputElement>('#marker-size-value');
const flatMarkerScaleInput = required<HTMLInputElement>('#flat-marker-scale');
const depthStrengthInput = required<HTMLInputElement>('#depth-strength');
const clampMarkerScaleInput = required<HTMLInputElement>('#clamp-marker-scale');
const minMarkerScaleInput = required<HTMLInputElement>('#min-marker-scale');
const maxMarkerScaleInput = required<HTMLInputElement>('#max-marker-scale');
const trailInput = required<HTMLInputElement>('#show-trail');
const trailLengthInput = required<HTMLInputElement>('#trail-length');
let mountedTrailLength = trailLengthInput.value;
const pathInput = required<HTMLInputElement>('#show-path');
const visualNote = required<HTMLElement>('#visual-note');
const webglView = required<HTMLSelectElement>('#webgl-view');
const webglCamera = required<HTMLSelectElement>('#webgl-camera');
const webglShape = required<HTMLSelectElement>('#webgl-shape');
const webglLighting = required<HTMLInputElement>('#webgl-lighting');
const webglCurrent = required<HTMLInputElement>('#webgl-current');
const webglTrail = required<HTMLInputElement>('#webgl-trail');
const webglAccumulate = required<HTMLInputElement>('#webgl-accumulate');
const webglPaint = required<HTMLInputElement>('#webgl-paint');
const webglHistory = [webglCurrent, webglTrail, webglAccumulate, webglPaint];
let mountedWebGLHistory = webglCurrent;
const paintInitialSteps = required<HTMLInputElement>('#paint-initial-steps');
const paintInitialStepsControl = required<HTMLElement>('#paint-initial-steps-control');
let mountedPaintInitialSteps = paintInitialSteps.value;
const paintLimitBehavior = required<HTMLSelectElement>('#paint-limit-behavior');
const paintLimitBehaviorControl = required<HTMLElement>('#paint-limit-behavior-control');
let mountedPaintLimitBehavior = paintLimitBehavior.value;
const accumulationLengthInput = required<HTMLInputElement>('#accumulation-length');
let mountedAccumulationLength = accumulationLengthInput.value;
const clearDrawingButton = required<HTMLButtonElement>('#clear-drawing');
const webglNote = required<HTMLElement>('#webgl-note');
const webglReadout = required<HTMLElement>('#webgl-frame');
const webglTime = required<HTMLOutputElement>('#webgl-time');
const webglSizeScale = required<HTMLOutputElement>('#webgl-size-scale');
const webglDepth = required<HTMLOutputElement>('#webgl-depth');
const parameterControls = required<HTMLElement>('#parameter-controls');
const customBounds = required<HTMLInputElement>('#custom-bounds');
const boundsInputs = {
  minX: required<HTMLInputElement>('#min-x'),
  maxX: required<HTMLInputElement>('#max-x'),
  minY: required<HTMLInputElement>('#min-y'),
  maxY: required<HTMLInputElement>('#max-y'),
};
const pauseButton = required<HTMLButtonElement>('#pause');
const resetButton = required<HTMLButtonElement>('#reset');
const fpsSelect = required<HTMLSelectElement>('#fps');
let mountedFps = fpsSelect.value;
const defaultsButton = required<HTMLButtonElement>('#defaults');
const status = required<HTMLElement>('#status');
const playbackNote = required<HTMLElement>('#playback-note');
let playbackFailure = '';
const shellFor = (renderer: RendererName) => required<HTMLElement>(`#panel-${renderer} .stage-shell`);
const canvas = required<HTMLCanvasElement>('#canvas-stage');
const webglCanvas = required<HTMLCanvasElement>('#webgl-stage');
const domViewport = required<HTMLElement>('#dom-stage');
const domMarker = required<HTMLElement>('#dom-marker');
const svgViewport = required<SVGSVGElement>('#svg-stage');
const svgMarker = required<SVGGraphicsElement>('#svg-marker');
const svgCircle = required<SVGCircleElement>('#svg-marker circle');
const svgFullPath = required<SVGPathElement>('#svg-full-path');
const svgTrailPath = required<SVGPathElement>('#svg-trail');

const directionOptions: readonly { value: Direction; label: string }[] = [
  { value: 'forward', label: 'Forward' },
  { value: 'reverse', label: 'Reverse' },
];
const directions = new Map<AnalyticMotionName, Direction>();
const directionFor = (name: AnalyticMotionName): Direction => directions.get(name) ?? 'forward';

const valuesByMotion = new Map<MotionName, Partial<Record<string, number>>>();
const valuesFor = (name: MotionName): Partial<Record<string, number>> => {
  let values = valuesByMotion.get(name);
  if (!values) {
    values = Object.fromEntries(parameterDefinitions[name].map(({ key, value }) => [key, value]));
    valuesByMotion.set(name, values);
  }
  return values;
};

const inclinationFor = (name: InclinedMotionName): number =>
  (valuesFor(name).inclinationDegrees ?? 0) * (Math.PI / 180);

const createMotion = (name: MotionName): MotionSource => {
  const p = valuesFor(name);
  const playback = isAnalyticMotion(name) ? { direction: directionFor(name), phase: p.phase } : undefined;
  switch (name) {
    case 'ellipse': return createEllipseMotion({
      ...playback, periodSeconds: p.periodSeconds, radiusX: p.radiusX, radiusY: p.radiusY, inclination: inclinationFor(name),
    });
    case 'rose': return createRoseMotion({ ...playback, periodSeconds: p.periodSeconds, inclination: inclinationFor(name) });
    case 'lissajous': return createLissajousMotion({ ...playback, periodSeconds: p.periodSeconds, cyclesX: p.cyclesX, cyclesY: p.cyclesY, cyclesZ: p.cyclesZ });
    case 'helix': return createHelixMotion({ ...playback, periodSeconds: p.periodSeconds, radius: p.radius, length: p.length, turns: p.turns });
    case 'vander-pol': return createVanderPolMotion({
      mu: p.mu, timeScale: p.timeScale, initialX: p.initialX, initialY: p.initialY, inclination: inclinationFor(name), runawayLimit: p.runawayLimit,
    });
    case 'duffing': return createDuffingMotion({ damping: p.damping, forcing: p.forcing, angularFrequency: p.angularFrequency, timeScale: p.timeScale, initialX: p.initialX, initialY: p.initialY, runawayLimit: p.runawayLimit });
    case 'lorenz': return createLorenzMotion({ sigma: p.sigma, rho: p.rho, beta: p.beta, timeScale: p.timeScale, initialX: p.initialX, initialY: p.initialY, initialZ: p.initialZ, runawayLimit: p.runawayLimit });
  }
};

let controller: RendererController | undefined;
let activeFraming: Framing;
let drawingCleared = false;
let webglController: WebGLController | undefined;
let manuallyPaused = false;
let activeMotionKind: MotionSource['kind'] = 'analytic';
let activeMotionName: MotionName = motionSelect.value as MotionName;
let motionBounds: Bounds;
let staticPath: SvgStaticPath | undefined;
let clearTrail: (() => void) | undefined;
let disposeTrail: (() => void) | undefined;
let cameraPreset: 'front' | 'oblique' = 'oblique';
let draggedCamera: OrthographicCamera | undefined;
let cameraDrag: { pointerId: number; x: number; y: number } | undefined;

const endCameraDrag = (): void => {
  const pointerId = cameraDrag?.pointerId;
  cameraDrag = undefined;
  webglCanvas.removeAttribute('data-dragging');
  if (pointerId !== undefined && webglCanvas.hasPointerCapture(pointerId)) webglCanvas.releasePointerCapture(pointerId);
};

const disposeCurrent = (): void => {
  endCameraDrag();
  controller?.dispose();
  controller = undefined;
  webglController = undefined;
  staticPath?.dispose();
  staticPath = undefined;
  disposeTrail?.();
  disposeTrail = undefined;
  clearTrail = undefined;
};

const updateOutputs = (): void => {
  zoomValue.value = `${Number(zoomInput.value).toFixed(1)}×`;
  offsetXValue.value = `${Math.round(Number(offsetXInput.value) * 100)}%`;
  offsetYValue.value = `${Math.round(Number(offsetYInput.value) * 100)}%`;
  sizeValue.value = `${sizeInput.value} px`;
};

const activeStage = (renderer: RendererName): void => {
  const panel = required<HTMLElement>(`#panel-${renderer}`);
  for (const candidate of rendererPanels) {
    candidate.hidden = candidate !== panel;
    candidate.tabIndex = 0;
  }
  for (const tab of rendererTabs) {
    const selected = tab.dataset.renderer === renderer;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
  }
  const settingsSlot = panel.querySelector('[data-settings-slot]')!;
  const previewSlot = panel.querySelector('[data-preview-slot]')!;
  if (librarySettings.parentElement !== settingsSlot) settingsSlot.append(librarySettings);
  if (previewControls.parentElement !== previewSlot) previewSlot.append(previewControls);
  canvas.hidden = renderer !== 'canvas';
  webglCanvas.hidden = renderer !== 'webgl';
  webglReadout.hidden = renderer !== 'webgl';
  domViewport.hidden = renderer !== 'dom';
  svgViewport.toggleAttribute('hidden', renderer !== 'svg');
  const bitmap = renderer === 'canvas' || renderer === 'webgl';
  const visibleOverflow = !bitmap && overflowSelect.value === 'visible';
  shellFor(renderer).style.overflow = visibleOverflow ? 'visible' : 'hidden';
  domViewport.style.overflow = visibleOverflow ? 'visible' : 'hidden';
  svgViewport.style.overflow = visibleOverflow ? 'visible' : 'hidden';
  overflowSelect.disabled = bitmap;
  overflowNote.textContent = bitmap
    ? 'Canvas always clips drawing to its existing bitmap.'
    : 'Visible overflow paints outside the reserved box when surrounding CSS allows it.';
};

const setBoundsInputs = (bounds: Bounds): void => {
  if (customBounds.checked) return;
  for (const key of ['minX', 'maxX', 'minY', 'maxY'] as const) {
    boundsInputs[key].value = String(bounds[key]);
    clearFieldError(boundsInputs[key]);
  }
};

const errorMessage = (error: unknown): string => error instanceof Error ? error.message : String(error);

const readableSpan = (min: number, max: number): boolean =>
  min < max && Number.isFinite(max - min) && Number.isFinite(min + max);

const readBounds = (): Bounds | undefined => {
  if (!customBounds.checked) return undefined;
  const axes = [['X', boundsInputs.minX, boundsInputs.maxX], ['Y', boundsInputs.minY, boundsInputs.maxY]] as const;
  const missingMessage = 'Custom bounds require all four numbers. Enter a finite value.';
  let missing = false;
  let invalid = false;
  for (const [axis, min, max] of axes) {
    const minimum = min.valueAsNumber;
    const maximum = max.valueAsNumber;
    const finite = Number.isFinite(minimum) && Number.isFinite(maximum);
    const invalidRange = finite && !readableSpan(minimum, maximum);
    for (const input of [min, max]) {
      if (!Number.isFinite(input.valueAsNumber)) setFieldError(input, missingMessage);
      else if (invalidRange) setFieldError(input, `The ${axis} minimum must be smaller than its maximum and the range must fit a finite view.`);
      else clearFieldError(input);
    }
    missing ||= !finite;
    invalid ||= invalidRange;
  }
  if (missing) throw new RangeError(missingMessage);
  if (invalid) throw new RangeError('Custom bounds need finite ranges with minimums smaller than maximums.');
  return {
    minX: boundsInputs.minX.valueAsNumber, maxX: boundsInputs.maxX.valueAsNumber,
    minY: boundsInputs.minY.valueAsNumber, maxY: boundsInputs.maxY.valueAsNumber,
  };
};

const readFraming = (markerScale = readMarkerScale()): Framing => {
  const bounds = readBounds();
  const fit = fitSelect.value as FrameFit;
  // Reserve for the largest native size cue across inclinations and camera angles.
  const peak = markerScale === false ? 1 : Math.max(markerScale.min ?? 0, Math.min(
    markerScale.max ?? Infinity,
    1 + (markerScale.strength ?? 1) * 0.5,
  ));
  // Oversized markers can exceed the viewport; padding must remain finite.
  const markerPadding = Math.min(Number.MAX_VALUE, peak * Number(sizeInput.value) + 3);
  const framing: Framing = {
    fit,
    zoom: Number(zoomInput.value),
    offsetX: Number(offsetXInput.value),
    offsetY: Number(offsetYInput.value),
    padding: fit === 'contain' ? markerPadding : 0,
  };
  return bounds ? { ...framing, bounds } : framing;
};

const updateMarkerScaleAvailability = (): void => {
  const flat = flatMarkerScaleInput.checked;
  depthStrengthInput.disabled = clampMarkerScaleInput.disabled = flat;
  minMarkerScaleInput.disabled = maxMarkerScaleInput.disabled = flat || !clampMarkerScaleInput.checked;
};

const updateAvailability = (motion: Pick<MotionSource, 'kind'>): void => {
  const dom = selectedRenderer === 'dom';
  const webgl = selectedRenderer === 'webgl';
  updateMarkerScaleAvailability();
  for (const input of Object.values(boundsInputs)) input.disabled = !customBounds.checked;
  webglView.disabled = !webgl;
  webglCamera.disabled = !webgl || webglView.value !== 'spatial';
  const canOrbit = webgl && webglView.value === 'spatial';
  for (const control of document.querySelectorAll<HTMLElement>('[data-renderers]')) {
    control.hidden = !control.dataset.renderers!.split(' ').includes(selectedRenderer);
  }
  historyConfig.hidden = dom;
  cameraConfig.hidden = !canOrbit;
  cameraPresetControl.hidden = !canOrbit;
  shadingConfig.hidden = !canOrbit;
  pathControl.hidden = dom || webgl || motion.kind !== 'analytic';
  webglCanvas.toggleAttribute('data-orbit-enabled', canOrbit);
  webglCanvas.tabIndex = canOrbit ? 0 : -1;
  if (!canOrbit) endCameraDrag();
  for (const control of [webglShape, ...webglHistory]) control.disabled = !webgl;
  webglLighting.disabled = !canOrbit;
  const painting = webglPaint.checked;
  paintInitialStepsControl.hidden = paintLimitBehaviorControl.hidden = !webgl || !painting;
  paintInitialSteps.disabled = paintLimitBehavior.disabled = !webgl || !painting;
  accumulationLengthInput.disabled = !webgl || (!webglAccumulate.checked && !painting);
  webglNote.textContent = !webgl
    ? 'Choose WebGL to view any motion in 3D.'
    : motionSelect.value === 'duffing'
      ? 'Duffing phase space: radius shows displacement, height shows velocity, and angle shows forcing phase. Retained drawing rotates with the camera. Sample limits bound retained geometry. Clear keeps time; reset restarts it.'
      : 'Retained drawing rotates with the 3D camera. Sample limits bound retained geometry. Clear keeps motion time; reset restarts it. Drawing is opaque.';
  if (canOrbit) webglNote.textContent += ' Drag with a mouse or one finger to orbit; arrow keys also rotate the view. Choose a camera preset to restore its angle.';
  if (painting && webgl) webglNote.textContent += paintLimitBehavior.value === 'pause'
    ? ' Ribbon paint stays until cleared; reaching its limit pauses the animation.'
    : ' At the ribbon paint limit, motion continues and the oldest paint is replaced.';
  trailInput.disabled = dom || webgl;
  trailLengthInput.disabled = !usesTrail();
  pathInput.disabled = dom || webgl || motion.kind !== 'analytic';
  const tailNote = 'Tail length bounds the retained trail samples; the oldest expire as motion advances.';
  visualNote.textContent = dom
    ? 'DOM moves your styled marker; Canvas, SVG, and WebGL provide optional trails. Full paths are available for periodic motions on Canvas and SVG.'
    : webgl
      ? `${tailNote} Paint ribbon uses the marker radius. At sample limit either pauses motion and preserves paint or trims the oldest paint as motion continues. Changing marker size does not affect depth testing.`
      : `${tailNote} Full paths ${motion.kind === 'stateful' ? 'require a periodic motion' : 'use cached geometry'}.`;
  if (painting && webgl) visualNote.textContent += ' Initial steps prefill the ribbon on start and reset. Each step advances motion by 1/120 second.';
};

const usesTrail = (): boolean => selectedRenderer === 'webgl' ? webglTrail.checked : selectedRenderer !== 'dom' && trailInput.checked;

const spatialView = (): boolean => selectedRenderer === 'webgl' && webglView.value === 'spatial';

// The example owns camera interaction; the rendering adapter receives snapshots.
const presetCameraForView = (): OrthographicCamera | undefined => {
  if (!spatialView()) return undefined;
  if (motionSelect.value === 'helix') {
    const { length = helixGeometry.length, radius = helixGeometry.radius } = valuesFor('helix');
    const axisCenter = length / 2;
    const extent = Math.max(1.7, Math.hypot(radius, axisCenter) + 0.25);
    const cameraScale = Math.max(1, extent / 3);
    return {
      position: cameraPreset === 'front'
        ? { x: 0, y: 7 * cameraScale, z: axisCenter }
        : { x: 5 * cameraScale, y: 5 * cameraScale, z: axisCenter - 4 * cameraScale },
      target: { x: 0, y: 0, z: axisCenter },
      up: { x: 0, y: 0, z: -1 },
      near: 0.1, far: 14 * cameraScale,
      bounds: { minX: -extent, maxX: extent, minY: -extent, maxY: extent },
    };
  }
  if (motionSelect.value === 'lorenz') {
    // Keep the nominal attractor centered and viewed along Y with Z up.
    const axisCenter = 27.5;
    const extent = 42.5;
    return {
      position: cameraPreset === 'front'
        ? { x: 0, y: -175, z: axisCenter }
        : { x: 125, y: -125, z: axisCenter + 100 },
      target: { x: 0, y: 0, z: axisCenter }, up: { x: 0, y: 0, z: 1 },
      near: 2.5, far: 350,
      bounds: { minX: -extent, maxX: extent, minY: -extent, maxY: extent },
    };
  }
  const motion = motionSelect.value;
  let viewExtent = motion === 'duffing' ? 2.1 : motion === 'vander-pol' ? 3.75 : motion === 'rose' ? 1.25 : 1.7;
  if (motion === 'ellipse') {
    const { radiusX = ellipseGeometry.radiusX, radiusY = ellipseGeometry.radiusY } = valuesFor('ellipse');
    // The largest radius bounds every projection, even while orbiting an edge-on ellipse.
    viewExtent = Math.max(radiusX, radiusY) * 1.25;
    if (!readableSpan(-viewExtent, viewExtent)) throw new RangeError('The ellipse radii must fit a finite camera view.');
  }
  const cameraScale = Math.max(1, viewExtent / 3);
  return {
    position: cameraPreset === 'front'
      ? { x: 0, y: 0, z: 7 * cameraScale }
      : { x: 5 * cameraScale, y: 4 * cameraScale, z: 5 * cameraScale },
    target: { x: 0, y: 0, z: 0 }, up: { x: 0, y: 1, z: 0 },
    near: 0.1, far: 14 * cameraScale,
    bounds: { minX: -viewExtent, maxX: viewExtent, minY: -viewExtent, maxY: viewExtent },
  };
};

const cameraForView = (): OrthographicCamera | undefined => {
  const preset = presetCameraForView();
  if (!preset || !draggedCamera) return preset;
  const target = preset.target!;
  const previousTarget = draggedCamera.target!;
  const { x, y, z } = draggedCamera.position;
  const offset = { x: x - previousTarget.x, y: y - previousTarget.y, z: z - previousTarget.z };
  const distance = Math.hypot(preset.position.x - target.x, preset.position.y - target.y, preset.position.z - target.z);
  const scale = distance / Math.hypot(offset.x, offset.y, offset.z);
  return {
    ...preset,
    // Equation changes can move the helix's center; retain the viewing angle
    // around its new target and use the new motion's camera bounds.
    position: {
      x: target.x + offset.x * scale,
      y: target.y + offset.y * scale,
      z: target.z + offset.z * scale,
    },
  };
};

const rotateCamera = (deltaX: number, deltaY: number): void => {
  const camera = cameraForView();
  if (!webglController || !camera || (deltaX === 0 && deltaY === 0)) return;
  const next = orbitCamera(camera, deltaX, deltaY);
  webglController.setCamera(next);
  draggedCamera = next;
  const alreadyDragged = webglCamera.value === 'custom';
  webglCamera.value = 'custom';
  if (!alreadyDragged) updateStatus();
};

const readWebGLMarker = (): WebGLMarkerOptions => {
  const hex = colorInput.value.slice(1);
  const channel = (offset: number) => Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
  return {
    radius: Number(sizeInput.value),
    color: [channel(0), channel(2), channel(4)],
    shape: webglShape.value as 'circle' | 'square',
  };
};

const writeWebGLReadout = (frame: WebGLFrame): void => {
  drawingCleared = false;
  webglTime.value = frame.elapsedSeconds.toFixed(3);
  webglSizeScale.value = (frame.pose.scale ?? 1).toFixed(2);
  webglDepth.value = frame.screen.visibilityDepth.toFixed(3);
};

let initialWebGLRender: { marker: WebGLMarkerOptions; frame?: WebGLFrame } | undefined;
const renderInitialWebGLFrame = <Result>(draw: () => Result): Result => {
  // Prefill runs synchronously. Read the brush once and publish only the final frame.
  initialWebGLRender = { marker: readWebGLMarker() };
  try {
    return draw();
  } finally {
    const frame = initialWebGLRender.frame;
    initialWebGLRender = undefined;
    if (frame) writeWebGLReadout(frame);
  }
};

const applyMarkerStyle = (): void => {
  const size = Number(sizeInput.value);
  const color = colorInput.value;
  domMarker.style.width = `${size * 2}px`;
  domMarker.style.height = `${size * 2}px`;
  domMarker.style.backgroundColor = color;
  domMarker.style.boxShadow = `0 0 ${size * 2}px ${color}`;
  const svgScale = svgViewport.viewBox.baseVal.width / (svgViewport.clientWidth || 960);
  svgCircle.setAttribute('r', String(size * svgScale));
  svgCircle.setAttribute('fill', color);
  svgCircle.setAttribute('stroke', color);
  svgFullPath.style.stroke = `${color}66`;
  svgTrailPath.style.stroke = `${color}aa`;
};

const trailDescription = (): string => `bounded trail (${mountedTrailLength} samples)`;

const readTrailLimit = (): number => {
  const count = trailLengthInput.valueAsNumber;
  if (!trailLengthInput.checkValidity() || !Number.isSafeInteger(count) || count < 1) {
    const message = 'Tail length must be a positive safe integer (1–9007199254740991 samples). The current animation is unchanged.';
    setFieldError(trailLengthInput, message);
    throw new RangeError(message);
  }
  clearFieldError(trailLengthInput);
  return count;
};

const readAccumulationLimit = (): number => {
  const count = accumulationLengthInput.valueAsNumber;
  if (!accumulationLengthInput.checkValidity() || !Number.isSafeInteger(count) || count < 1) {
    const message = 'Retained samples / paint limit must be a positive safe integer (1–9007199254740991 samples). The current animation is unchanged.';
    setFieldError(accumulationLengthInput, message);
    throw new RangeError(message);
  }
  clearFieldError(accumulationLengthInput);
  return count;
};

const readPaintInitialSteps = (): number => {
  const count = paintInitialSteps.valueAsNumber;
  if (!Number.isSafeInteger(count) || count < 0 || count > Number(paintInitialSteps.max)) {
    const message = 'Initial steps must be a whole number from 0 to 120,000.';
    rejectChange(paintInitialSteps, message);
    throw new RangeError(message);
  }
  return count;
};

const readMarkerScale = (): MarkerScaleOptions => {
  if (flatMarkerScaleInput.checked) {
    for (const input of [depthStrengthInput, minMarkerScaleInput, maxMarkerScaleInput]) clearFieldError(input);
    return false;
  }
  const read = (input: HTMLInputElement, label: string): number => {
    const value = input.valueAsNumber;
    if (input.value.trim() === '' || !input.checkValidity() || !Number.isFinite(value) || value < 0) {
      const message = `${label} must be finite and nonnegative. The current animation is unchanged.`;
      setFieldError(input, message);
      throw new RangeError(message);
    }
    clearFieldError(input);
    return value;
  };
  const strength = read(depthStrengthInput, 'Depth strength');
  if (!clampMarkerScaleInput.checked) {
    clearFieldError(minMarkerScaleInput);
    clearFieldError(maxMarkerScaleInput);
    return { strength };
  }
  const min = read(minMarkerScaleInput, 'Minimum marker scale');
  const max = read(maxMarkerScaleInput, 'Maximum marker scale');
  if (min > max) {
    const message = 'Minimum marker scale must not exceed maximum marker scale. The current animation is unchanged.';
    setFieldError(minMarkerScaleInput, message);
    setFieldError(maxMarkerScaleInput, message);
    throw new RangeError(message);
  }
  return { strength, min, max };
};

// A failed edit that was rolled back no longer needs an error once a
// subsequent settings change succeeds. Invalid draft values keep theirs.
const rejectedChanges = new Set<HTMLInputElement | HTMLSelectElement>();
const rejectChange = (control: HTMLInputElement | HTMLSelectElement, message: string): void => {
  rejectedChanges.add(control);
  setFieldError(control, message);
};

const updateStatus = (): void => {
  for (const control of rejectedChanges) clearFieldError(control);
  rejectedChanges.clear();
  const bitmap = selectedRenderer === 'canvas' || selectedRenderer === 'webgl';
  const overflow = bitmap ? 'bitmap clipping' : `${overflowSelect.value} overflow`;
  const webgl = selectedRenderer === 'webgl'
    ? ` ${spatialView() ? `${motionSelect.value === 'duffing' ? '3D phase space' : 'True 3D'}, ${draggedCamera ? 'dragged' : cameraPreset} orthographic camera` : 'Planar coordinates'}; ${webglTrail.checked ? trailDescription() : webglPaint.checked ? `ribbon paint brush (${mountedAccumulationLength} sample limit)` : webglAccumulate.checked ? `accumulating drawing (${mountedAccumulationLength} samples)` : 'current marker only'}.`
    : '';
  const trail = selectedRenderer !== 'webgl' && selectedRenderer !== 'dom' && trailInput.checked
    ? ` ${trailDescription()}.` : '';
  status.textContent = `${motionSelect.selectedOptions[0].text} on ${rendererTabs.find((tab) => tab.dataset.renderer === selectedRenderer)!.textContent!.trim()}; ${fitSelect.value} at ${zoomInput.value}×, position ${offsetXValue.value}/${offsetYValue.value}, ${overflow}.${webgl}${trail}`;
  if (webglController?.isPaintFull() && webglPaint.checked) status.textContent += paintLimitBehavior.value === 'pause'
    ? ' Paint limit reached.'
    : ' Paint capacity reached; the oldest paint is replaced as motion continues.';
};

const updatePlayback = (): void => {
  const active = document.activeElement;
  const paintFull = Boolean(webglController?.isPaintFull() && mountedPaintLimitBehavior === 'pause');
  pauseButton.textContent = manuallyPaused ? 'Resume' : 'Pause';
  pauseButton.disabled = !controller || paintFull;
  resetButton.disabled = !controller;
  clearDrawingButton.disabled = !webglController;
  const note = !controller
    ? `Playback is unavailable.${playbackFailure ? ` ${playbackFailure}` : ''}`
    : paintFull
      ? 'Clear the drawing to resume. Reset starts the motion over and can refill the paint limit.'
      : '';
  if (playbackNote.textContent !== note) playbackNote.textContent = note;
  playbackNote.hidden = !note;
  if (active instanceof HTMLButtonElement && active.disabled && [pauseButton, resetButton, clearDrawingButton].includes(active)) {
    const next = paintFull ? clearDrawingButton : defaultsButton;
    next.focus({ preventScroll: true });
  }
};

const mount = (): boolean => {
  let replacingController = false;
  try {
    const motionName = motionSelect.value as MotionName;
    const motion = createMotion(motionName);
    const markerScale = readMarkerScale();
    const framing = readFraming(markerScale);
    const sourceBounds = framing.bounds ?? motion.bounds;
    if (!readableSpan(sourceBounds.minX, sourceBounds.maxX) || !readableSpan(sourceBounds.minY, sourceBounds.maxY)) {
      throw new RangeError('The motion bounds must fit a finite view.');
    }
    const camera = cameraForView();
    if (camera) validateOrthographicCamera(camera);
    const fps = fpsSelect.value === '' ? undefined : Number(fpsSelect.value);
    const playback = { framing, markerScale, autoplay: !manuallyPaused, fps };
    const hasTrail = usesTrail();
    const maxSamples = hasTrail ? readTrailLimit() : 128;
    const retainsSamples = selectedRenderer === 'webgl' && (webglAccumulate.checked || webglPaint.checked);
    const accumulationMaxSamples = retainsSamples ? readAccumulationLimit() : 12000;
    const paint = selectedRenderer === 'webgl' && webglPaint.checked ? {
      maxSamples: accumulationMaxSamples,
      initialSteps: readPaintInitialSteps(),
      limitBehavior: paintLimitBehavior.value as 'pause' | 'trim-oldest',
    } : false;
    replacingController = true;
    disposeCurrent();
    const renderer = selectedRenderer;
    activeMotionKind = motion.kind;
    motionBounds = motion.bounds;
    activeStage(renderer);
    updateAvailability(motion);
    setBoundsInputs(camera?.bounds ?? motion.bounds);
    mountedPaintLimitBehavior = paintLimitBehavior.value;
    applyMarkerStyle();
    activeFraming = framing;

    if (renderer === 'canvas') {
      // Read the current color on redraw so a theme change keeps the trail and motion.
      const marker = { get color() { return colorInput.value; }, radius: Number(sizeInput.value) };
      const trail = trailInput.checked && !trailInput.disabled
        ? createCanvasTrail<MotionSample>({ maxSamples, get color() { return `${marker.color}aa`; }, width: 2 }) : undefined;
      const path = pathInput.checked && !pathInput.disabled && motion.kind === 'analytic'
        ? createCanvasPath(motion, { get color() { return `${marker.color}66`; }, width: 1 }) : undefined;
      clearTrail = trail?.clear;
      controller = animateCanvas(canvas, motion, {
        ...playback,
        marker,
        ...(trail || path ? { render(frame, context) {
          path?.(frame, context);
          trail?.(frame, context);
          renderCanvasMarker(frame, context, marker);
        } } : {}),
      });
    } else if (renderer === 'webgl') {
      webglController = renderInitialWebGLFrame(() => animateWebGL(webglCanvas, motion, {
        ...playback, lighting: spatialView() && webglLighting.checked,
        camera, accumulate: webglAccumulate.checked ? { maxSamples: accumulationMaxSamples } : false,
        trail: webglTrail.checked ? { maxSamples, width: 2 } : false,
        paint,
        onPaintLimit() {
          manuallyPaused = true;
          if (webglController) {
            updatePlayback();
            updateStatus();
          }
        },
        position: motionName !== 'duffing' ? undefined : (frame): Point3D => {
          if (!spatialView()) return { x: frame.pose.x, y: frame.pose.y, z: 0 };
          const { x, y, forcingPhaseRadians } = frame.sample as DuffingSample;
          // A positive, bounded radius avoids folding displacement through
          // the cylinder axis; circular phase has no wrap discontinuity.
          const radius = 1.2 + 0.8 * Math.tanh(x / 3);
          return { x: radius * Math.cos(forcingPhaseRadians), y: y / 3, z: radius * Math.sin(forcingPhaseRadians) };
        },
        marker(frame) {
          if (initialWebGLRender) {
            initialWebGLRender.frame = frame;
            return initialWebGLRender.marker;
          }
          writeWebGLReadout(frame);
          return readWebGLMarker();
        },
      }));
      controller = webglController;
    } else if (renderer === 'dom') {
      controller = animateDom({ viewport: domViewport, marker: domMarker }, motion, playback);
    } else {
      staticPath = pathInput.checked && !pathInput.disabled && motion.kind === 'analytic'
        ? createSvgStaticPath({ viewport: svgViewport, path: svgFullPath, motion, framing }) : undefined;
      const trail = trailInput.checked && !trailInput.disabled
        ? createSvgTrail<MotionSample>({ viewport: svgViewport, path: svgTrailPath, maxSamples }) : undefined;
      clearTrail = trail?.clear;
      disposeTrail = trail?.dispose;
      controller = animateSvg({ viewport: svgViewport, marker: svgMarker }, motion, {
        ...playback,
        ...(trail ? { render(frame, targets) {
          trail.render(frame);
          renderSvgMarker(frame, targets);
        } } : {}),
      });
    }
    activeMotionName = motionName;
    mountedFps = fpsSelect.value;
    if (hasTrail) mountedTrailLength = trailLengthInput.value;
    else {
      trailLengthInput.value = mountedTrailLength;
      clearFieldError(trailLengthInput);
    }
    if (retainsSamples) mountedAccumulationLength = accumulationLengthInput.value;
    else {
      accumulationLengthInput.value = mountedAccumulationLength;
      clearFieldError(accumulationLengthInput);
    }
    if (paint) mountedPaintInitialSteps = paintInitialSteps.value;
    mountedWebGLHistory = webglHistory.find((radio) => radio.checked)!;
    playbackFailure = '';
    updatePlayback();
    updateStatus();
    return true;
  } catch (error) {
    status.textContent = errorMessage(error);
    if (replacingController) {
      playbackFailure = errorMessage(error);
      updatePlayback();
    }
    return false;
  }
};

const applyFraming = (framing: Framing): void => {
  controller?.setFraming(framing);
  activeFraming = framing;
  staticPath?.update(framing);
};

const updateFraming = (): void => {
  updateOutputs();
  try {
    applyFraming(readFraming());
    updateStatus();
  } catch (error) {
    status.textContent = errorMessage(error);
  }
};

const mountParameterChange = (
  control: HTMLInputElement | HTMLSelectElement, apply: () => void, revert: () => void,
): boolean => {
  const previousCamera = draggedCamera;
  const previousCameraChoice = webglCamera.value;
  apply();
  if (mount()) {
    clearFieldError(control);
    return true;
  }
  // Failed validation retains the old source; controls must describe that source.
  revert();
  draggedCamera = previousCamera;
  webglCamera.value = previousCameraChoice;
  rejectChange(control, `Change rejected. ${status.textContent}`);
  return false;
};

const renderParameterControls = (): void => {
  parameterControls.replaceChildren();
  const name = motionSelect.value as MotionName;
  const values = valuesFor(name);
  const definitions = isAnalyticMotion(name) ? [...parameterDefinitions[name], phaseParameter] : parameterDefinitions[name];
  for (const definition of definitions) {
    const label = document.createElement('label');
    label.textContent = definition.label;
    const input = document.createElement('input');
    input.type = 'number';
    input.id = `parameter-${definition.key}`;
    input.required = definition.value !== undefined;
    if (definition.description) input.title = definition.description;
    input.step = String(definition.step ?? 'any');
    if (definition.min !== undefined) input.min = String(definition.min);
    if (definition.max !== undefined) input.max = String(definition.max);
    input.value = String(values[definition.key] ?? '');
    input.dataset.parameter = definition.key;
    input.addEventListener('input', () => clearFieldError(input));
    input.addEventListener('change', () => {
      const previousValue = values[definition.key];
      const candidate = !input.required && input.value === '' ? undefined : input.valueAsNumber;
      const belowMinimum = candidate !== undefined && definition.min !== undefined
        && (definition.minExclusive ? candidate <= definition.min : candidate < definition.min);
      const aboveMaximum = candidate !== undefined && definition.max !== undefined && candidate > definition.max;
      if (!input.checkValidity() || (candidate !== undefined && !Number.isFinite(candidate))
        || belowMinimum || aboveMaximum || (definition.nonzero && candidate === 0)) {
        input.value = String(previousValue ?? '');
        const bounds = [
          definition.min === undefined ? undefined : `${definition.minExclusive ? 'greater than' : 'at least'} ${definition.min}`,
          definition.max === undefined ? undefined : `at most ${definition.max}`,
        ].filter(Boolean);
        const requirement = bounds.length ? ` ${bounds.join(' and ')}` : '';
        const type = definition.step === 1 ? 'a whole number' : definition.nonzero ? 'a finite nonzero number' : 'a finite number';
        status.textContent = `${definition.label} is outside its allowed range. Enter ${type}${requirement}.`;
        rejectChange(input, status.textContent);
        return;
      }
      mountParameterChange(input, () => { values[definition.key] = candidate; }, () => {
        values[definition.key] = previousValue;
        input.value = String(previousValue ?? '');
      });
    });
    label.append(input);
    const row = document.createElement('div');
    row.setAttribute('data-field-row', '');
    row.append(label);
    parameterControls.append(row);
  }
  if (isAnalyticMotion(name)) {
    const label = document.createElement('label');
    label.textContent = 'Direction';
    const select = document.createElement('select');
    select.id = 'parameter-direction';
    select.dataset.parameter = 'direction';
    for (const option of directionOptions) select.add(new Option(option.label, option.value));
    select.value = directionFor(name);
    const phase = required<HTMLInputElement>('#parameter-phase');
    const updatePlaceholder = (): void => { phase.placeholder = directionFor(name) === 'reverse' ? '1' : '0'; };
    updatePlaceholder();
    select.addEventListener('change', () => {
      const previousDirection = directionFor(name);
      const option = directionOptions.find((candidate) => candidate.value === select.value);
      if (!option) return;
      if (mountParameterChange(select, () => { directions.set(name, option.value); }, () => {
        directions.set(name, previousDirection);
        select.value = previousDirection;
      })) updatePlaceholder();
    });
    label.append(select);
    parameterControls.append(label);
  }
};

for (const control of [flatMarkerScaleInput, depthStrengthInput, clampMarkerScaleInput, minMarkerScaleInput, maxMarkerScaleInput]) {
  control.addEventListener('change', () => {
    updateMarkerScaleAvailability();
    try {
      const markerScale = readMarkerScale();
      const framing = readFraming(markerScale);
      controller?.setMarkerScale(markerScale);
      applyFraming(framing);
      updateStatus();
    } catch (error) {
      status.textContent = errorMessage(error);
    }
  });
}

motionSelect.addEventListener('change', () => {
  const previousView = webglView.value;
  const previousCamera = draggedCamera;
  const previousCameraChoice = webglCamera.value;
  const hadCustomBounds = customBounds.checked;
  if (selectedRenderer === 'webgl') webglView.value = 'spatial';
  draggedCamera = undefined;
  webglCamera.value = cameraPreset;
  customBounds.checked = false;
  if (mount()) {
    hasExplicitMotion = true;
    clearFieldError(motionSelect);
    renderParameterControls();
  } else {
    motionSelect.value = activeMotionName;
    webglView.value = previousView;
    draggedCamera = previousCamera;
    webglCamera.value = previousCameraChoice;
    customBounds.checked = hadCustomBounds;
    updateAvailability({ kind: activeMotionKind });
    rejectChange(motionSelect, `Motion change rejected. ${status.textContent}`);
  }
});
const selectRenderer = (renderer: RendererName): void => {
  if (selectedRenderer === renderer) return;
  const previous = selectedRenderer;
  const previousView = webglView.value;
  const previousMotion = motionSelect.value as MotionName;
  const previousDraggedCamera = draggedCamera;
  const previousCameraOption = webglCamera.value;
  selectedRenderer = renderer;
  renderMotionOptions(hasExplicitMotion ? previousMotion : undefined);
  const motionChanged = motionSelect.value !== previousMotion;
  if (motionChanged) {
    draggedCamera = undefined;
    webglCamera.value = cameraPreset;
    renderParameterControls();
  }
  if (renderer === 'webgl') webglView.value = 'spatial';
  if (!mount() && required<HTMLElement>(`#panel-${renderer}`).hidden) {
    // Validation failed before the panel switch. Keep selection and controls
    // coherent even if the current renderer could not create a controller.
    selectedRenderer = previous;
    renderMotionOptions(previousMotion);
    if (motionChanged) renderParameterControls();
    draggedCamera = previousDraggedCamera;
    webglCamera.value = previousCameraOption;
    webglView.value = previousView;
    updateAvailability({ kind: activeMotionKind });
    activeStage(previous);
    rendererTabs.find((tab) => tab.dataset.renderer === previous)!.focus({ preventScroll: true });
  }
};
for (const tab of rendererTabs) {
  tab.addEventListener('click', () => selectRenderer(tab.dataset.renderer as RendererName));
  tab.addEventListener('focus', () => {
    for (const candidate of rendererTabs) candidate.tabIndex = candidate === tab ? 0 : -1;
  });
  tab.addEventListener('keydown', (event) => {
    const index = rendererTabs.indexOf(tab);
    const next = event.key === 'ArrowRight' ? (index + 1) % rendererTabs.length
      : event.key === 'ArrowLeft' ? (index + rendererTabs.length - 1) % rendererTabs.length
      : event.key === 'Home' ? 0 : event.key === 'End' ? rendererTabs.length - 1 : undefined;
    if (next === undefined) return;
    event.preventDefault();
    rendererTabs[next].focus();
  });
}
tablist.addEventListener('focusout', (event) => {
  if (event.relatedTarget instanceof Node && tablist.contains(event.relatedTarget)) return;
  for (const tab of rendererTabs) tab.tabIndex = tab.dataset.renderer === selectedRenderer ? 0 : -1;
});
for (const control of [fitSelect, zoomInput, offsetXInput, offsetYInput]) control.addEventListener('input', updateFraming);
overflowSelect.addEventListener('change', () => { activeStage(selectedRenderer as RendererName); updateStatus(); });

// Follow the resolved theme until the user picks a brush color. Retained
// WebGL samples keep their original colors, and a cleared frame stays empty.
new MutationObserver(() => {
  if (!useThemeColor) return;
  colorInput.value = themeMarkerColor();
  if (selectedRenderer === 'dom' || selectedRenderer === 'svg') return applyMarkerStyle();
  if (webglController && (drawingCleared || webglPaint.checked || webglAccumulate.checked)) return;
  controller?.setFraming(activeFraming);
}).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });

for (const control of [colorInput, sizeInput]) control.addEventListener('change', () => {
  if (control === colorInput) useThemeColor = false;
  updateOutputs();
  if (webglController) updateFraming(); else mount();
});
pathInput.addEventListener('change', () => {
  if (mount()) clearFieldError(pathInput);
  else {
    pathInput.checked = !pathInput.checked;
    rejectChange(pathInput, `Path change rejected. ${status.textContent}`);
  }
});
trailInput.addEventListener('change', () => {
  (trailInput.checked ? webglTrail : webglCurrent).checked = true;
  if (mount()) clearFieldError(trailInput);
  else {
    trailInput.checked = !trailInput.checked;
    mountedWebGLHistory.checked = true;
    rejectChange(trailInput, `Trail change rejected. ${status.textContent}`);
  }
});
for (const radio of webglHistory) {
  radio.addEventListener('change', () => {
    const previousTrail = trailInput.checked;
    trailInput.checked = webglTrail.checked;
    if (mount()) webglHistory.forEach(clearFieldError);
    else {
      const wasFocused = document.activeElement === radio;
      mountedWebGLHistory.checked = true;
      trailInput.checked = previousTrail;
      rejectChange(radio, `History change rejected. ${status.textContent}`);
      if (wasFocused) mountedWebGLHistory.focus({ preventScroll: true });
    }
  });
}
trailLengthInput.addEventListener('change', () => {
  try { readTrailLimit(); }
  catch (error) { status.textContent = errorMessage(error); return; }
  mount();
});
accumulationLengthInput.addEventListener('change', () => {
  try { readAccumulationLimit(); }
  catch (error) { status.textContent = errorMessage(error); return; }
  mount();
});
paintInitialSteps.addEventListener('input', () => clearFieldError(paintInitialSteps));
paintInitialSteps.addEventListener('change', () => {
  clearFieldError(paintInitialSteps);
  try { readPaintInitialSteps(); }
  catch (error) {
    paintInitialSteps.value = mountedPaintInitialSteps;
    status.textContent = errorMessage(error);
    return;
  }
  if (!mount()) {
    paintInitialSteps.value = mountedPaintInitialSteps;
    rejectChange(paintInitialSteps, `Initial steps change rejected. ${status.textContent}`);
  }
});
paintLimitBehavior.addEventListener('change', () => {
  if (mount()) clearFieldError(paintLimitBehavior);
  else {
    paintLimitBehavior.value = mountedPaintLimitBehavior;
    rejectChange(paintLimitBehavior, `Paint limit policy change rejected. ${status.textContent}`);
    updateAvailability({ kind: activeMotionKind });
  }
});
webglShape.addEventListener('change', updateFraming);
webglLighting.addEventListener('change', () => {
  webglController?.setLighting(spatialView() && webglLighting.checked);
});
for (const control of [webglView, webglCamera]) control.addEventListener('change', () => {
  if (!webglController) return;
  const previousCameraPreset = cameraPreset;
  const previousDraggedCamera = draggedCamera;
  if (control === webglCamera) {
    cameraPreset = webglCamera.value as 'front' | 'oblique';
    draggedCamera = undefined;
  }
  let camera: OrthographicCamera | undefined;
  try {
    camera = cameraForView();
    if (camera) validateOrthographicCamera(camera);
  } catch (error) {
    cameraPreset = previousCameraPreset;
    draggedCamera = previousDraggedCamera;
    webglCamera.value = draggedCamera ? 'custom' : cameraPreset;
    webglView.value = webglCanvas.hasAttribute('data-orbit-enabled') ? 'spatial' : 'planar';
    status.textContent = errorMessage(error);
    rejectChange(control, errorMessage(error));
    return;
  }
  try {
    endCameraDrag();
    const hadCustomBounds = customBounds.checked;
    customBounds.checked = false;
    for (const input of Object.values(boundsInputs)) input.disabled = true;
    // Coordinate views change the position mapping; camera presets reproject trails.
    if (control === webglView) webglController.clear();
    setBoundsInputs(camera?.bounds ?? motionBounds);
    webglCamera.disabled = !spatialView();
    updateAvailability(createMotion(motionSelect.value as MotionName));
    webglController.setCamera(camera);
    webglController.setLighting(spatialView() && webglLighting.checked);
    if (hadCustomBounds || control === webglView) updateFraming();
    else updateStatus();
    updatePlayback();
  } catch (error) {
    status.textContent = errorMessage(error);
  }
});

webglCanvas.addEventListener('pointerdown', (event) => {
  if (!spatialView() || !webglController || !event.isPrimary || event.button !== 0 || cameraDrag) return;
  webglCanvas.setPointerCapture(event.pointerId);
  cameraDrag = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
  webglCanvas.setAttribute('data-dragging', '');
  webglCanvas.focus({ preventScroll: true });
  event.preventDefault();
});
webglCanvas.addEventListener('pointermove', (event) => {
  if (cameraDrag?.pointerId !== event.pointerId) return;
  if (event.pointerType === 'mouse' && (event.buttons & 1) === 0) { endCameraDrag(); return; }
  const dx = event.clientX - cameraDrag.x;
  const dy = event.clientY - cameraDrag.y;
  cameraDrag.x = event.clientX;
  cameraDrag.y = event.clientY;
  try { rotateCamera(dx, dy); }
  catch (error) { endCameraDrag(); status.textContent = errorMessage(error); }
  event.preventDefault();
});
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
  webglCanvas.addEventListener(type, (event) => {
    if (cameraDrag?.pointerId === event.pointerId) endCameraDrag();
  });
}
webglCanvas.addEventListener('keydown', (event) => {
  if (!spatialView()) return;
  const delta = { ArrowLeft: [-20, 0], ArrowRight: [20, 0], ArrowUp: [0, -20], ArrowDown: [0, 20] }[event.key];
  if (!delta) return;
  rotateCamera(delta[0], delta[1]);
  event.preventDefault();
});
clearDrawingButton.addEventListener('click', () => {
  webglController?.clear();
  drawingCleared = true;
  updatePlayback();
  updateStatus();
  status.textContent += ' Drawing cleared; motion time is unchanged.';
});
const updateBounds = (): void => {
  // Report errors in this section even when another section is also invalid.
  try { readBounds(); }
  catch (error) { status.textContent = errorMessage(error); return; }
  updateFraming();
};
customBounds.addEventListener('change', () => {
  for (const input of Object.values(boundsInputs)) {
    input.disabled = !customBounds.checked;
    if (input.disabled) clearFieldError(input);
  }
  updateBounds();
});
for (const input of Object.values(boundsInputs)) input.addEventListener('change', updateBounds);

pauseButton.addEventListener('click', () => {
  if (!controller || pauseButton.disabled) return;
  if (manuallyPaused) controller.resume();
  else controller.pause();
  manuallyPaused = !manuallyPaused;
  updatePlayback();
});
resetButton.addEventListener('click', () => {
  clearTrail?.();
  if (webglController) renderInitialWebGLFrame(() => webglController?.reset());
  else controller?.reset();
  updatePlayback();
  updateStatus();
});
fpsSelect.addEventListener('change', () => {
  if (mount()) clearFieldError(fpsSelect);
  else {
    fpsSelect.value = mountedFps;
    rejectChange(fpsSelect, `Frame rate change rejected. ${status.textContent}`);
  }
});
defaultsButton.addEventListener('click', () => {
  valuesByMotion.clear();
  directions.clear();
  fpsSelect.value = '';
  manuallyPaused = false;
  selectedRenderer = 'webgl';
  hasExplicitMotion = false;
  renderMotionOptions();
  fitSelect.value = fitSelect.options[0].value;
  zoomInput.value = '1';
  offsetXInput.value = '0';
  offsetYInput.value = '0';
  overflowSelect.value = 'clip';
  useThemeColor = true;
  colorInput.value = themeMarkerColor();
  sizeInput.value = '9';
  flatMarkerScaleInput.checked = false;
  depthStrengthInput.value = '1';
  clampMarkerScaleInput.checked = false;
  minMarkerScaleInput.value = '0.25';
  maxMarkerScaleInput.value = '1';
  trailInput.checked = false;
  trailLengthInput.value = mountedTrailLength = '128';
  pathInput.checked = false;
  webglView.value = 'spatial';
  webglCamera.value = 'oblique';
  cameraPreset = 'oblique';
  draggedCamera = undefined;
  webglShape.value = 'circle';
  webglLighting.checked = false;
  webglCurrent.checked = true;
  paintInitialSteps.value = paintInitialSteps.defaultValue;
  paintLimitBehavior.value = 'pause';
  accumulationLengthInput.value = mountedAccumulationLength = '12000';
  customBounds.checked = false;
  for (const input of Object.values(boundsInputs)) input.disabled = true;
  for (const control of document.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input[aria-invalid], select[aria-invalid]')) {
    clearFieldError(control);
  }
  updateOutputs();
  syncRanges();
  renderParameterControls();
  mount();
  defaultsButton.focus({ preventScroll: true });
});
window.addEventListener('pagehide', event => {
  if (!event.persisted) disposeCurrent();
});
window.addEventListener('blur', endCameraDrag);

for (const input of Object.values(boundsInputs)) input.disabled = true;
updateOutputs();
renderMotionOptions();
renderParameterControls();
mount();
