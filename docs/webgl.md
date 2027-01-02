# WebGL reference

Use `animateWebGL` from `oscillate-wildly/webgl` to draw a moving marker on a canvas. Add a connected tail with `trail`, keep copies of earlier markers with `accumulate`, or draw a continuous ribbon with `paint`.

See [playback controls](./integration.md#frame-callback-and-controller-reference) and [motion coordinates](./motions.md#samples-and-bounds).

## Canvas setup and planar drawing

Use a dedicated canvas with positive CSS dimensions and positive `width` and `height` attributes. The adapter owns the WebGL 1 context, so give Canvas 2D code a separate canvas. Handle the error in your application if the browser cannot provide the context or allocate required resources.

Run this example in a browser after `document.body` exists. For a canvas that resizes with the page, follow the [bitmap sizing example](./integration.md#canvas-2d).

```ts
import { createEllipseMotion } from "oscillate-wildly";
import { animateWebGL } from "oscillate-wildly/webgl";

const canvas = document.createElement("canvas");
canvas.style.width = "480px";
canvas.style.height = "320px";
const dpr = window.devicePixelRatio || 1;
canvas.width = Math.round(480 * dpr);
canvas.height = Math.round(320 * dpr);
document.body.append(canvas);

const controller = animateWebGL(canvas, createEllipseMotion({ inclination: Math.PI / 3 }), {
  framing: { fit: "contain", padding: 10 },
  accumulate: { maxSamples: 12000 },
  marker: (frame) => ({
    radius: 6,
    color: [0.2, 0.6, (Math.sin(frame.elapsedSeconds) + 1) / 2],
  }),
});

// On application teardown:
// controller.dispose();
```

The example leaves colored markers along the ellipse. Omit `accumulate` to show only the current marker. Style the background in your application, since the empty canvas is transparent.

## Spatial drawing and projection

A **planar** view draws the motion on a flat surface. Add `camera` to view
it from any angle in 3D. The camera is **orthographic**. Parallel lines stay
parallel, and distant objects keep their size. The marker can change size
separately to suggest depth.

With a camera, ellipse, Rose, Lissajous, helix, Van der Pol, and Lorenz use their sample XYZ coordinates by default. Custom samples can supply `z`. Flat samples sit at Z = 0.

This example shows a 3D Lissajous curve with a trail.

```ts
import { createLissajousMotion } from "oscillate-wildly";
import { animateWebGL } from "oscillate-wildly/webgl";

const canvas = document.createElement("canvas");
canvas.style.width = "480px";
canvas.style.height = "320px";
const dpr = window.devicePixelRatio || 1;
canvas.width = Math.round(480 * dpr);
canvas.height = Math.round(320 * dpr);
document.body.append(canvas);

const spatial = animateWebGL(canvas, createLissajousMotion(), {
  camera: {
    position: { x: 5, y: 4, z: 6 },
    target: { x: 0, y: 0, z: 0 },
    up: { x: 0, y: 1, z: 0 },
    near: 0.1,
    far: 20,
    bounds: { minX: -2, maxX: 2, minY: -2, maxY: 2 },
  },
  framing: { fit: "contain", padding: 10 },
  trail: { maxSamples: 128, width: 2 },
  marker: { radius: 5, color: [0.3, 0.8, 1] },
});
```

`mapSample` maps samples into display coordinates. `position` overrides those coordinates from the shared `Frame<S>` before projection. For stateful motions, `frame.pose` blends display coordinates between simulation steps. `frame.sample` holds the latest snapshot, which the camera uses for Van der Pol and Lorenz XYZ by default.

The playground's **Duffing** view maps the forcing angle around a cylinder, velocity to height, and displacement to radius.

```ts
import { createDuffingMotion } from "oscillate-wildly";
import { animateWebGL } from "oscillate-wildly/webgl";

export function mountDuffing(canvas: HTMLCanvasElement) {
  return animateWebGL(canvas, createDuffingMotion(), {
    camera: {
      position: { x: 5, y: 4, z: 5 },
      bounds: { minX: -2.1, maxX: 2.1, minY: -2.1, maxY: 2.1 },
    },
    framing: { fit: "contain" },
    position({ sample }) {
      const { x, y, forcingPhaseRadians: angle } = sample;
      const radius = 1.2 + 0.8 * Math.tanh(x / 3);
      return { x: radius * Math.cos(angle), y: y / 3, z: radius * Math.sin(angle) };
    },
  });
}
```

### Camera settings

The camera uses a fixed view. If part of the path disappears, check the visible rectangle (`bounds`) and distance limits (`near` and `far`).

| Field | Default | Behavior |
| --- | --- | --- |
| `position` | Required | Where the camera sits. Use finite XYZ coordinates distinct from `target`. |
| `target` | `{ x: 0, y: 0, z: 0 }` | The point the camera looks toward. Use finite XYZ coordinates. |
| `up` | `{ x: 0, y: 1, z: 0 }` | Orients the screen's top. Use a finite, nonzero XYZ direction that isn't parallel to the line of sight. |
| `bounds` | Required | A rectangle with finite coordinates and positive width and height. Positive Y points down in this rectangle. `framing.bounds` takes precedence. |
| `near` | `0.1` | The closest visible distance along the viewing direction. Use a finite, nonnegative number. |
| `far` | `100` | The farthest visible distance along the viewing direction. Use a finite number greater than `near`. |

The adapter copies fixed settings on creation and on `setCamera()`. To animate the view, supply `camera: (frame) => cameraSettings` and derive settings from `frame.elapsedSeconds`. The callback receives the shared `Frame<S>` before projection.

The adapter checks and copies the result for each initial paint sample and fresh render, including resize. The view applies to current and retained drawing. Lighting-only redraws and context replays reuse the last rendered view.

Use `projectOrthographic(pose, viewport, camera, framing?)` from `oscillate-wildly` or `oscillate-wildly/core` to project a point without WebGL. It returns CSS-pixel coordinates and `visibilityDepth`, which can fall outside `[0, 1]` when the point is clipped.

### Marker and brush size in 3D

By default, the live marker and brush grow as they approach the camera and
shrink as they move away. A 10-pixel radius can range from 5 to 15 pixels.
Use `markerScale: false` for a constant radius. This leaves visibility unchanged.

The scale is `1 + 0.5 * clamp(d, -1, 1)`. Here `d` is the distance from the
center toward the viewer divided by the motion's reach in that direction.
It is negative behind the center. `clamp` limits it to the range −1 to 1.

Without `mapSample`, the six spatial built-ins use their model center and extent, even when `position` supplies the point. A face-on ellipse has constant marker size, including when its orbit is tilted. The ellipse's extent accounts for both radii. Lissajous uses a cube with `[-1, 1]` on each axis. Helix uses a cylinder centered at half its length. Rose and Van der Pol use radii of 1 and 3. Lorenz uses a radius of 27.5 centered at `(0, 0, 27.5)`.

For custom spatial coordinates, including those from `mapSample` or a Duffing `position` function, the center is `camera.target` and the extent is half the larger width or height of `camera.bounds`. Custom or mapped flat poses without a `position` override keep their planar size cue, as does unmapped Duffing.

Accumulated dots and paint keep the sizes they had when drawn.

## Options and appearance

`animateWebGL(canvas, motion, options?)` returns a `WebGLController`. The `oscillate-wildly/webgl` entry also exports `AnimateWebGLOptions`, `WebGLFrame`, `WebGLProjectedPose`, `WebGLMarkerOptions`, `WebGLColor`, trail/paint/accumulation option types, and `WebGLLightingOptions`.

| Option | Default | Behavior |
| --- | --- | --- |
| `framing` | `{}` | Uses [contain framing](./integration.md#shared-framing-and-marker-size) with up to 16 CSS pixels of padding. |
| `markerScale` | Native size cue | Use `false` for constant size or `{ strength?, min?, max? }` to adjust the cue. |
| `mapSample` | Motion-specific mapping | `(sample) => Pose` overrides the default planar and camera mappings. |
| `autoplay` | `true` | Plays automatically when the canvas is drawable and playback is allowed. |
| `fps` | Uncapped | Finite positive cap on scheduled frames per second. See [shared playback options](./integration.md#shared-playback-options). |
| `offscreen` | `true` | Suspends work when the target is outside the viewport. |
| `marker` | `{}` | Appearance object or `(frame) => appearance \| null`. |
| `camera` | Omitted | Orthographic camera object or `(frame) => camera`. Omission selects planar projection. |
| `position` | Planar display coordinates or model XYZ in camera mode | `(frame) => ({ x, y, z })` selects coordinates. |
| `visibilityDepth` | `0.5` | Finite planar number or `(frame) => number`. `0` is near and `1` is far. Values outside that interval are clipped. Camera mode derives this depth from position. |
| `trail` | `false` | `true` or `{ maxSamples?, width?, color? }`. Defaults to `128` samples and a full width of `1` CSS pixel. Color follows the current marker, or red when skipped. |
| `accumulate` | `false` | `true` or `{ maxSamples? }`. Keeps up to `12000` markers by default and drops the oldest at capacity. |
| `paint` | `false` | `true` or `{ initialSteps?, maxSamples?, limitBehavior? }`. Defaults to `0` initial steps, `12000` samples, and `"pause"`. |
| `onPaintLimit` | Omitted | Runs once when the paint budget fills in `"pause"` mode. `clear()` and `reset()` start a new budget. |
| `lighting` | `false` | `true` or an options object adds shading to the drawing. |

Choose at most one of `trail`, `accumulate`, and `paint`. Enabling more than one throws `TypeError`. Every `maxSamples` must be a positive safe integer. Trail width must be finite and nonnegative. Set it to zero to hide the line.

The default marker is a red circle (`color: [1, 0, 0]`) with a radius of 5 CSS pixels. Set `shape` to `"circle"` or `"square"` and supply `color` as three numbers from 0 to 1 for red, green and blue. The radius must be finite and nonnegative. WebGL multiplies it by `pose.scale` (default `1`).

Markers are flat, face the camera, and draw fully opaque regardless of `pose.opacity`. Nearer drawing covers farther drawing. At equal depth, the geometry drawn last covers earlier geometry.

Appearance callbacks receive a `WebGLFrame<S>` with display coordinates in `pose` and CSS-pixel coordinates and clipping depth in `screen`. Use `projectSample(sample)` to apply the mapping, position override, size cue, and current camera or planar depth to another sample. Use `project(pose)` for existing display coordinates. Return `null` to skip the marker or lift the brush.

## Retained drawing

**Trail** draws a tail of earlier positions alongside the current marker. A change in `pathSegment`, such as when a helix loops, breaks the line. The budget applies across all segments. With `maxSamples: 1` the trail has only one point and draws no line.

**Accumulation** saves each marker's coordinates, size, color, shape, and planar depth. Redraws at the same motion time replace the current sample if it changes. Returning `null` preserves the history. `maxSamples: 1` keeps only the latest marker.

**Paint** joins the marker's brush shapes into a ribbon. The radius times `pose.scale` sets the brush size. Squares can be wider along diagonals. A stroke's starting camera, canvas size, and framing set its orientation and size in drawing units. Rotating the camera later can turn the stroke edge-on.

Changes to radius, shape, and color apply to future deposits. Redraws at the same point or while paused leave existing paint intact.

A `null` marker, zero radius, or break in the motion path lifts the brush. The next deposit starts a separate stroke with fresh settings. Brush shapes cap each stroke, so circles give rounded ends.

Use `"pause"` to stop and preserve the paint at the sample limit. Clear or reset the budget before resuming with an active brush. Use `"trim-oldest"` to keep drawing at capacity, dropping the oldest paint and preserving gaps between strokes. `maxSamples: 1` keeps only the latest brush shape.

Try ribbon paint by replacing the spatial example's `trail` option with `paint: { maxSamples: 12000, limitBehavior: "pause" }`.

### Starting with a painted ribbon

Set `paint.initialSteps` to a nonnegative safe integer. Both WebGL entry points paint the starting sample and advance by that many 1/120-second steps before the first frame, even with `autoplay: false`. For example, `1200` advances the motion ten seconds. The default `0` paints only the start. Stateful sources advance from their current snapshot. Analytic sources sample the corresponding elapsed times.

Initial painting runs synchronously once the canvas is drawable. The adapter calls the configured camera, position, planar depth, and marker callbacks for each sample. Large counts or expensive callbacks can delay the first frame.

The starting sample counts toward `maxSamples` if it deposits paint. A lifted brush can advance without depositing. In `"pause"` mode, reaching capacity stops initial stepping and can call `onPaintLimit` before you receive the controller. In `"trim-oldest"` mode, all steps run and the newest paint is retained.

`reset()` repeats the initial steps from the configured starting sample. `clear()` removes the paint and leaves motion time unchanged. Resizing, moving the camera and restoring a lost context preserve existing paint without repeating the steps.

### Paint-only entry point

Import `animateWebGLPaint` from `oscillate-wildly/webgl/paint` to let a bundler include only the paint drawing mode. The entry shares the same camera, lighting, brush settings, and controller. It enables paint by default with a 12000-sample limit and the `"pause"` policy. Pass an already sized canvas to the following example.

```ts
import { createLissajousMotion } from "oscillate-wildly";
import { animateWebGLPaint } from "oscillate-wildly/webgl/paint";

export function mountPaint(canvas: HTMLCanvasElement) {
  return animateWebGLPaint(canvas, createLissajousMotion(), {
    camera: {
      position: { x: 5, y: 4, z: 6 },
      bounds: { minX: -2, maxX: 2, minY: -2, maxY: 2 },
    },
    lighting: true,
    paint: { initialSteps: 1200, maxSamples: 12000, limitBehavior: "trim-oldest" },
  });
}
```

## Lighting

Ambient light sets the base brightness. Directional light brightens surfaces that face it. Specular highlights make surfaces look shiny, and the depth cue darkens drawing toward the far clipping plane.

Lighting defaults to `false` and displays the original colors. Pass `true` or `{}` to enable the defaults below. The adapter copies each settings object on creation or `setLighting()` and fills omitted fields with defaults.

| Field | Default | Constraints and meaning |
| --- | --- | --- |
| `ambient.color` | `[1, 1, 1]` | Three finite RGB channels in `[0, 1]`. |
| `ambient.intensity` | `0.3` | Finite value in `[0, 4096]`. |
| `directional.direction` | `[-0.45, 0.65, 1]` | Three finite components pointing toward the light. Use a nonzero vector. The adapter normalizes its length. |
| `directional.space` | `"view"` | Use `"view"` for a light that moves with the camera or `"world"` for a light fixed to the drawing's axes. |
| `directional.color` | `[1, 1, 1]` | Three finite RGB channels in `[0, 1]`. Also tints highlights. |
| `directional.intensity` | `0.7` | Finite value in `[0, 4096]`. Zero also turns off highlights. |
| `specular.intensity` | `0.12` | Finite value in `[0, 4096]`. Zero gives matte shading. Effective strength `specular.intensity * directional.intensity / 0.7` must also be at most `4096`. |
| `specular.shininess` | `24` | Finite value in `[1 / 16384, 16384]`. Higher values give sharper highlights. |
| `depthCue.strength` | `0.3` | Finite value in `[0, 1]`. Zero turns off depth darkening independently. |

Malformed objects, field types, and direction spaces throw `TypeError`. Invalid numeric values, channels, or a zero direction throw `RangeError`. Invalid `setLighting()` configurations preserve the previous settings. Creation validates lighting before allocating GPU resources.

View axes are X right, Y up, and Z toward the viewer. Camera rotation maps world light directions into those axes. In a flat view, world `[x, y, z]` becomes view `[x, -y, -z]`. With built-in coordinates, helix uses `[x, -z, y]` and Lorenz uses `[y, -z, -x]` in every drawing mode.

Add these calls after the `spatial` example to adjust the lighting on its marker and trail.

```ts
import type { WebGLLightingOptions } from "oscillate-wildly/webgl";

const lighting: WebGLLightingOptions = {
  ambient: { intensity: 0.2 },
  directional: { direction: [1, -1, 2], space: "world", color: [1, 0.85, 0.65] },
  specular: { intensity: 0.15, shininess: 32 },
  depthCue: { strength: 0 },
};
spatial.setLighting(lighting);
```

Call `spatial.setLighting(true)` to restore default lighting or `spatial.setLighting(false)` to display the original colors.

Lighting preserves stored colors. Paint is shaded on both sides, including the end caps. Markers stay flat. There are no shadows or custom shaders. See [Rendering internals](./rendering-internals.md) for surface normals and WebGL extension fallback.

## Controller and recovery

`WebGLController` extends the root `RendererController` type with retained-drawing, camera, and lighting controls.

| Method | Effect |
| --- | --- |
| `pause()`, `resume()`, `isPaused()` | Pause, request playback, or read the pause state. Playback also depends on canvas availability and paint capacity. |
| `reset()` | Discards retained history, restarts motion, and renders the initial drawing. |
| `setFraming(framing)` | Reprojects without restarting time or changing manual pause. |
| `setMarkerScale(options)` | Updates the size cue while keeping motion time. It can resize the current accumulated marker. For paint, it sizes future deposits. |
| `dispose()` | Removes listeners/observers and deletes live GPU resources. |
| `clear()` | Erases the drawing immediately and keeps the current motion time. The next render can draw again. After clearing a full paint budget, call `resume()` to continue. |
| `setCamera(camera \| undefined)` | Copies and checks a fixed camera and reprojects the drawing. Pass `undefined` for a flat view. |
| `setLighting(lighting)` | Replaces shading and redraws the cached scene without invoking application callbacks, adding samples, or changing time/pause. After `clear()`, lighting changes keep the drawing empty. |
| `isPaintFull()` | Reports whether paint has reached its sample limit. Returns false outside paint mode. Trim mode can keep playing at the limit. |

Resizing the canvas reprojects retained drawing, even while paused. A zero width or height suspends playback. Clear the drawing before adding samples in a different coordinate system.

Context loss stops motion time. On restoration, the adapter rebuilds the drawing from saved history. Pause, page visibility, offscreen suspension, and reduced-motion preferences still apply.

Lighting updates during loss reuse saved inputs without running callbacks again. Camera, framing, and marker-scale updates apply on recovery. If restoration fails, the adapter disposes the controller and throws.

The canvas clips the drawing at its edges. The renderer uses opaque shapes with hard edges and has no perspective mode. For interactive camera controls, connect your inputs to `setCamera()`. See the [library overview](../README.md) for package entry points and quick start.
