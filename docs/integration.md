# Integrating DOM, Canvas 2D, and SVG

Choose [DOM](#dom) for an HTML element, [Canvas 2D](#canvas-2d) for drawing
in pixels, [SVG](#svg) for vector shapes, or [WebGL](./webgl.md) for 3D.
To draw with your own code, use [`animate`](#custom-playback-with-animate).

After [setup](../README.md#install), copy the HTML, CSS and TypeScript for
one example. Each `mount…` function starts an animation and returns a
function that stops it. For example, save `const stop = mountDom()` and
call `stop()` before removing the dot. [Choose a motion](./motions.md) for your app.

## Ownership and client lifecycle

- **Create the elements first.** Your app styles the drawing area (viewport)
  and moving element (marker). You can import the library on the server.
  Start playback in the browser once the elements exist. In a framework,
  return the cleanup function from the component's effect or mount hook.
- **Give the viewport a size.** Width and height must be finite and positive.
  A zero size pauses playback. Where available, `ResizeObserver` detects size
  changes so the adapter can redraw and resume.
- **Use one controller per target.** The target is the DOM or SVG marker, or
  the canvas itself. Dispose the controller before reusing its target. Sharing
  a target or [stateful simulation](./motions.md#source-lifecycle-and-time)
  between controllers throws. You can share an analytic curve such as an ellipse.
- **Expect an initial frame** even when paused, provided the viewport has a
  size. Hidden pages and reduced motion suspend playback even after `resume()`.
  Canvas 2D and WebGL pause offscreen by default. SVG can opt in. DOM keeps
  running offscreen.

## Custom playback with animate

Use `animate` to drive your own drawing or app state. Pass an existing element to `mountCoordinates` to display a helix's coordinates and elapsed time.

```ts
import { animate, createHelixMotion } from "oscillate-wildly";

export function mountCoordinates(output: HTMLElement): () => void {
  const motion = createHelixMotion({ direction: "reverse" });
  const controller = animate(motion, (sample, { elapsedSeconds }) => {
    const coordinates = [sample.x, sample.y, sample.z].map(value => value.toFixed(2));
    output.textContent = `${elapsedSeconds.toFixed(1)} s (${coordinates.join(", ")})`;
  }, { fps: 30 });

  return () => controller.dispose();
}
```

`animate` returns an [`AnimationController`](#frame-callback-and-controller-reference). The callback runs immediately at setup and on `reset()` with both times set to zero. During playback, `elapsedSeconds` is the playback time and `deltaSeconds` is the change since the last callback. Numerical samples come from the latest completed simulation step. See [motions](./motions.md) for model time and coordinates.

### Shared playback options

`animate` and every adapter accept `PlaybackOptions`.

| Option | Default and contract |
| --- | --- |
| `autoplay` | `true`. With `false`, the initial frame renders and playback waits for `resume()`. |
| `fps` | Defaults to the browser's frame rate. Set a finite positive number to cap scheduled renders or callbacks per second of active playback. Each browser frame advances motion by at most 50 ms. Initial, reset and explicit redraws bypass the cap. |

## DOM

Give the viewport `position: relative`. Size the marker and position it absolutely at the top-left corner. Call `mountDom()` to move the dot's center along an ellipse.

```html
<div id="dom-field" aria-hidden="true">
  <div id="dom-dot"></div>
</div>
```

```css
#dom-field {
  position: relative;
  width: min(100%, 640px);
  height: 320px;
  overflow: hidden;
  background: #111827;
}
#dom-dot {
  position: absolute;
  left: 0;
  top: 0;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: #7dd3fc;
}
```

```ts
import { createEllipseMotion } from "oscillate-wildly";
import { animateDom } from "oscillate-wildly/dom";

export function mountDom(): () => void {
  const viewport = document.querySelector<HTMLElement>("#dom-field");
  const marker = document.querySelector<HTMLElement>("#dom-dot");
  if (!viewport || !marker) throw new Error("DOM animation markup is missing");

  const controller = animateDom({ viewport, marker }, createEllipseMotion(), {
    framing: { fit: "contain", padding: 20 },
  });
  return () => controller.dispose();
}
```

`animateDom(targets, motion, options?)` measures the viewport's bounding rectangle in CSS pixels. It sets the marker's inline transform to translation, centering with `translate(-50%, -50%)`, optional scale, then the original transform. It uses `frame.pose.opacity` when supplied and the original inline opacity otherwise. Disposal restores both inline styles. Your app handles clipping and additional style changes from a custom renderer.

| DOM option | Contract |
| --- | --- |
| `framing`, `markerScale`, `mapSample` | [Shared framing and marker options](#shared-framing-and-marker-size). |
| `autoplay`, `fps` | [Shared playback options](#shared-playback-options). |
| `render` | Optional `(frame, targets) => void`. Replaces default transform, scale, and opacity rendering. |

## Canvas 2D

Call `mountCanvas()` to draw an ellipse, a trail and a moving dot. A canvas
has two sizes.

- CSS sets the display size. Use `frame.screen` directly for CSS pixels.
- The `width` and `height` attributes set the number of pixels available to
  draw (the bitmap). Multiply the CSS size by `window.devicePixelRatio` for
  sharp lines on high-resolution screens. Resizing the bitmap clears it and
  resets the drawing settings, so redraw after resizing.

```html
<canvas id="canvas-field" aria-hidden="true"></canvas>
```

```css
#canvas-field {
  display: block;
  width: min(100%, 640px);
  height: 320px;
  background: #111827;
}
```

```ts
import { createEllipseMotion, type EllipseSample } from "oscillate-wildly";
import { animateCanvas, renderCanvasMarker } from "oscillate-wildly/canvas";
import { createCanvasPath } from "oscillate-wildly/canvas/path";
import { createCanvasTrail } from "oscillate-wildly/canvas/trail";

export function mountCanvas(): () => void {
  const canvas = document.querySelector<HTMLCanvasElement>("#canvas-field");
  if (!canvas) throw new Error("Canvas animation markup is missing");

  const framing = { fit: "contain" as const, padding: 20 };
  const motion = createEllipseMotion({ radiusX: 2 });
  const path = createCanvasPath(motion, { color: "#334155" });
  const trail = createCanvasTrail<EllipseSample>({ color: "#7dd3fc", width: 2 });

  const sizeBitmap = (): void => {
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const width = Math.max(1, Math.round(rect.width * dpr));
    const height = Math.max(1, Math.round(rect.height * dpr));
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
  };
  sizeBitmap();

  const controller = animateCanvas(canvas, motion, {
    framing,
    render(frame, context) {
      path(frame, context);
      trail(frame, context);
      renderCanvasMarker(frame, context, { radius: 6, color: "#f8fafc" });
    },
  });
  const resize = (): void => {
    sizeBitmap();
    // Redraw even when paused: changing bitmap attributes clears its contents.
    controller.setFraming(framing);
  };
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  window.addEventListener("resize", resize);

  return () => {
    observer.disconnect();
    window.removeEventListener("resize", resize);
    controller.dispose();
    trail.clear();
  };
}
```

This example uses `ResizeObserver` and checks pixel density on window resize.
If your app changes framing, keep `framing` up to date. Call `resize()` if you
detect a pixel density change separately.

`animateCanvas(canvas, motion, options?)` requires a 2D drawing context.
It saves the context, resets the transform, optionally clears the bitmap,
scales to CSS pixels and restores the context after drawing.

| Canvas option | Default and contract |
| --- | --- |
| `framing`, `markerScale`, `mapSample` | [Shared framing and marker options](#shared-framing-and-marker-size). |
| `autoplay`, `fps` | [Shared playback options](#shared-playback-options). |
| `offscreen` | Defaults to `true`. Set `false` to continue when scrolled out of view. |
| `clear` | Defaults to `true`, which clears the entire bitmap before each render. Set `false` to keep previous drawings. |
| `marker` | Appearance object or `(frame) => appearance`. Set `radius` (default `5` CSS pixels), `color` (string, gradient, or pattern, default `"red"`), and `opacity` (defaults to the pose's opacity or `1`). |
| `render` | Optional `(frame, context) => void`. Replaces the built-in marker, while clearing and context scaling still occur. |

`renderCanvasMarker(frame, context, markerOptions?)` draws a filled circle with radius multiplied by `frame.pose.scale ?? 1`. It uses `markerOptions.opacity ?? frame.pose.opacity ?? 1` for opacity. Call it after you draw the paths in a custom callback to put the standard marker on top.

## SVG

Call `mountSvg()` to move a circle around an ellipse with a trail. Center the marker shape at `(0, 0)`. Set `fill="none"` on the paths and place them before the marker to draw them behind it. Your app controls the SVG size, geometry, styles, `viewBox`, `preserveAspectRatio`, and clipping.

```html
<svg id="svg-field" viewBox="0 0 640 320" aria-hidden="true">
  <path id="svg-full-path" fill="none" stroke="#334155" stroke-width="2" />
  <path id="svg-trail" fill="none" stroke="#7dd3fc" stroke-width="2" />
  <circle id="svg-dot" cx="0" cy="0" r="6" fill="#f8fafc" />
</svg>
```

```css
#svg-field {
  display: block;
  width: min(100%, 640px);
  height: 320px;
  overflow: hidden;
  background: #111827;
}
```

```ts
import { createEllipseMotion, type EllipseSample } from "oscillate-wildly";
import { animateSvg, renderSvgMarker } from "oscillate-wildly/svg";
import { createSvgStaticPath } from "oscillate-wildly/svg/path";
import { createSvgTrail } from "oscillate-wildly/svg/trail";

export function mountSvg(): () => void {
  const viewport = document.querySelector<SVGSVGElement>("#svg-field");
  const marker = document.querySelector<SVGGraphicsElement>("#svg-dot");
  const fullPath = document.querySelector<SVGPathElement>("#svg-full-path");
  const trailPath = document.querySelector<SVGPathElement>("#svg-trail");
  if (!viewport || !marker || !fullPath || !trailPath) {
    throw new Error("SVG animation markup is missing");
  }

  const motion = createEllipseMotion({ radiusX: 2 });
  const framing = { fit: "contain" as const, padding: 20 };
  const path = createSvgStaticPath({ viewport, path: fullPath, motion, framing });
  const trail = createSvgTrail<EllipseSample>({ viewport, path: trailPath });
  const controller = animateSvg({ viewport, marker }, motion, {
    framing,
    render(frame, targets) {
      trail.render(frame);
      renderSvgMarker(frame, targets);
    },
    onReset: () => trail.clear(),
    onDispose: () => {
      trail.dispose();
      path.dispose();
    },
  });
  return () => controller.dispose();
}
```

`animateSvg(targets, motion, options?)` measures the SVG's local CSS size, using its bounding rectangle when either client dimension is zero. It converts positions using `viewBox`, `preserveAspectRatio`, and the target's parent transforms. The default renderer adds translation and scale to the original `transform`. It uses `frame.pose.opacity` when supplied and the original `opacity` otherwise. Disposal restores both attributes before `onDispose`.

| SVG option | Default and contract |
| --- | --- |
| `framing`, `markerScale`, `mapSample` | [Shared framing and marker options](#shared-framing-and-marker-size). |
| `autoplay`, `fps` | [Shared playback options](#shared-playback-options). |
| `offscreen` | Defaults to `false`. Set `true` to pause when scrolled out of view. |
| `render` | Optional `(frame, targets) => void` that replaces default marker rendering. Call `renderSvgMarker(frame, targets)` to draw the standard marker as part of your callback. |
| `onReset` | Optional `() => void`, called after motion reset and before the reset frame renders. |
| `onDispose` | Optional `() => void`, called once after controller resources and marker attributes are restored. |

After changing the SVG `viewBox` or a parent transform, call `controller.setFraming()` with the current framing and call the static path's `render()`. This redraws both using the updated coordinates, even if the CSS size stays the same.

## Trail and static path reference

A **trail** connects recent positions. A **static path** shows a whole
analytic curve, including parts the marker hasn't reached yet.

Trails adapt to changes in framing and size. Redrawing at the same time
updates the last point. A change in `pathSegment` starts a new line. Returning to time zero
after playback clears the trail. Use `clear()` to empty it directly.

### Canvas helpers

Call the returned function as `draw(frame, context)`. Each helper accepts a
`width` in CSS pixels (default `1`) and a `color` string, gradient or pattern.
Release the function when you're done.

- `createCanvasTrail(options?)` from `oscillate-wildly/canvas/trail` defaults
  to `maxSamples: 128` and `color: "rgba(255, 0, 0, 0.45)"`. Call
  `draw.clear()` to clear the history.
- `createCanvasPath(motion, options?)` from `oscillate-wildly/canvas/path`
  defaults to `maxSegments: 2048` and `color: "rgba(255, 0, 0, 0.3)"`.
  Pass the same motion as the adapter. The helper uses `motion.at(phase)`
  and `frame.projectSample(sample)`, aiming for two CSS pixels per segment.
  It caches the curve until the projection changes, so map the same sample
  to the same point each time.

### SVG helpers

Supply a `viewport` and a styled `path` in each options object. Call
`dispose()` on each helper separately or in `onDispose` to restore the path's
original drawing data (`d`), removing the attribute if it was absent.

- `createSvgTrail(options)` from `oscillate-wildly/svg/trail` defaults to
  `maxSamples: 128`. Call `render(frame)` to draw or `clear()` to empty the path.
- `createSvgStaticPath(options)` from `oscillate-wildly/svg/path` also requires
  an analytic `motion`. It estimates curve length with `motion.at(phase)` and
  aims for `segmentLength: 2` CSS pixels up to `maxSegments: 2048` by default.
  It draws immediately. Call `render()` to redraw manually. Where available,
  `ResizeObserver` handles resizes until disposal. `renderSvgStaticPath` returns the same kind of helper.

Pass matching `mapSample` and `framing` options to the SVG marker and path.
When changing the view, call both `controller.setFraming(nextFraming)` and
`path.update(nextFraming)`. Calling `path.update()` restores default framing.

Use positive safe integers for `maxSamples` and `maxSegments` and a finite
positive `segmentLength`. Invalid values throw `RangeError`. A trail needs
at least two points to draw a line.

## Shared framing and marker size

Framing fits a rectangle (the bounds) to the viewport. Use display coordinates before conversion to pixels.

| `framing` field | Default and meaning |
| --- | --- |
| `fit` | `"contain"` (default) fits the whole rectangle without stretching. `"cover"` fills the viewport without stretching and can crop the drawing. `"stretch"` scales the width and height separately. |
| `zoom` | Defaults to `1`. Must be finite and greater than zero. Values above one enlarge the drawing. |
| `padding` | Applies only to `contain`. Defaults to 16 CSS pixels or a quarter of the shorter side, whichever is smaller. An explicit inset must be finite and nonnegative. At half the shorter side or more, the path shrinks to a point. |
| `offsetX`, `offsetY` | Default to `0`. Positive values move right and down as fractions of the viewport dimensions. For example, `offsetX: 0.1` moves right by 10% of its width. |
| `bounds` | Defaults to the motion's bounds. Set `{ minX, maxX, minY, maxY }` to use your own, with a finite positive width and height. |

Use padding to make room for marker size, stroke, or glow. Zoom and offsets can move the drawing beyond the viewport. Tilted motions use the bounds for zero tilt to keep framing stable. Custom mappings or motion parameters may need custom bounds. See [motions](./motions.md).

For a 5-pixel radius, a scale of `2` produces a 10-pixel radius.
Read the multiplier from `frame.screen.scale` or `frame.pose.scale`.
Set `markerScale: false` for a constant size. Omit it for the motion's
default variation or pass the settings below. In 3D, size follows
[depth in the camera view](./webgl.md#spatial-drawing-and-projection).

| Field | Default and meaning |
| --- | --- |
| `strength` | Defaults to `1`. Set `0` for base size before applying limits, or go above `1` for more variation. |
| `min` | Lower size limit, default `0`. |
| `max` | Upper size limit, omitted by default. |

The adapter calculates `1 + strength * (nativeScale - 1)` and limits the
result to the range from `min` to `max`. A missing scale counts as `1`.
Changing size leaves Z and visibility unchanged. Custom renderers decide
how to use scale and opacity.

Use finite, nonnegative settings with `min <= max`. Invalid numbers throw
`RangeError`.

### Map sample coordinates

Each adapter accepts `mapSample` to turn a raw sample into a `Pose` with display coordinates, optional scale, and optional opacity. If it changes the motion's extent, supply `framing.bounds` in the new coordinates. In the SVG example, pass this function to both `animateSvg` and `createSvgStaticPath` to swap the ellipse's axes.

```ts
const mapSample = ({ x, y }: EllipseSample) => ({ x: y, y: x });
```

For that example's `radiusX: 2` and default `radiusY: 1`, set `framing.bounds` to `{ minX: -1, maxX: 1, minY: -2, maxY: 2 }` in both calls. The Canvas path helper uses the adapter's mapping automatically.

## Frame callback and controller reference

Render callbacks receive a `Frame<S>`. TypeScript infers `S` from the motion and includes each sample type when you choose between motions. Import `Frame` from `oscillate-wildly` or `oscillate-wildly/core`.

| Field | What it contains |
| --- | --- |
| `frame.sample` | The raw sample from the motion. |
| `frame.pose` | Display position before converting to pixels, with any scale and opacity. For numerical motions, it blends between simulation steps. |
| `frame.screen` | The display position in CSS pixels. |
| `frame.viewport` | The viewport width and height in CSS pixels. |
| `frame.elapsedSeconds` | How long the motion has been playing, excluding time spent paused. |
| `frame.pathSegment` | An optional value that changes when the motion jumps to a new segment. |

- Use `frame.screen` for the moving marker. A simulation can be slightly ahead of its displayed position.
- Use `frame.projectSample(sample)` for another point on the same motion. It applies the display mapping and marker scale, then converts to pixels.
- Use `frame.project(pose)` if you already have display coordinates and scale.

Size the canvas as in the [Canvas 2D example](#canvas-2d) before calling `mountHelix(canvas)`. The fixed points and moving dot use the helix's X and Z coordinates as their horizontal and vertical positions.

```ts
import { createHelixMotion } from "oscillate-wildly";
import { animateCanvas, renderCanvasMarker } from "oscillate-wildly/canvas";

export function mountHelix(canvas: HTMLCanvasElement): () => void {
  const helix = createHelixMotion();
  const points = Array.from({ length: 65 }, (_, i) => helix.at(i / 64));
  const controller = animateCanvas(canvas, helix, {
    render(frame, ctx) {
      ctx.fillStyle = "#64748b";
      for (const point of points) {
        const { x, y } = frame.projectSample(point);
        ctx.fillRect(x - 1, y - 1, 2, 2);
      }
      renderCanvasMarker(frame, ctx, { color: "#38bdf8" });
    },
  });
  return () => controller.dispose();
}
```

Keep callbacks short and synchronous. If a scheduled callback or motion throws, the controller disposes itself and rethrows the error.

Import `AnimationController` and `RendererController` from `oscillate-wildly`. `animate` returns an `AnimationController` with playback controls. The adapters also provide `setFraming()` and `setMarkerScale()` through `RendererController`. `WebGLController` adds [WebGL controls](./webgl.md#controller-and-recovery).

| Method | Observable behavior |
| --- | --- |
| `pause()` | Pauses playback and holds the current frame. |
| `resume()` | Clears manual pause. Playback runs when visibility, size, motion preferences, and adapter availability allow it. |
| `reset()` | Returns the motion to its starting point at time zero. Calls any `onReset` before redrawing the initial frame. A manually paused motion stays paused. |
| `setFraming(framing)` | Replaces the framing settings and redraws at the current time, even while paused. Omitted fields revert to defaults. |
| `setMarkerScale(options)` | Accepts `false` or an options object like `markerScale`. Replaces the entire scale configuration and redraws without resetting time or pause. Omitted fields revert to defaults. |
| `isPaused()` | Reports whether manual pause or a playback condition such as document visibility, reduced motion, zero size, offscreen checks, or an unavailable renderer is suspending playback. |
| `dispose()` | Stops playback, removes observers and listeners, releases the target and stateful source for reuse, and runs adapter cleanup. Calling it again has no effect. |

After disposal, controller updates have no effect. Track disposal separately
from pause. DOM and SVG restore marker styles or attributes. Canvas 2D leaves
the last drawing visible until you clear it. Clean up any helpers and changes
made by your custom renderer.
