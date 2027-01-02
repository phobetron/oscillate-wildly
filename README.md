# Oscillate Wildly

Move a dot along a curve or get coordinates for your own animation.
Try a circular orbit, a helix or the butterfly-shaped Lorenz attractor.

[Try the playground](https://phobetron.github.io/oscillate-wildly/) · [Documentation](https://phobetron.github.io/oscillate-wildly/docs/) · [Build your first animation](./docs/quickstart.md)

## Install

```sh
pnpm add oscillate-wildly
```

Use a build tool that handles npm imports. The package ships ES modules
with TypeScript types and works with JavaScript too. The [quickstart](./docs/quickstart.md)
uses TypeScript, Node.js 20.19 or later and pnpm.

## Choose how to use a motion

A **motion** describes how a point moves. A **sample** gives its coordinates
at one instant.

| What you want to do | Where to start |
| --- | --- |
| Get coordinates in your own animation loop | [Sample with your own clock](#sample-with-your-own-clock) |
| Draw it yourself each time the library updates | [Schedule samples with `animate`](#schedule-samples-with-animate) |
| Let the library move an element or draw on a canvas | [Choose a renderer](#choose-a-renderer) |

### Sample with your own clock

```ts
import { createHelixMotion } from 'oscillate-wildly';

const helix = createHelixMotion({ length: 8, turns: -3, periodSeconds: 12 });
const { x, y, z } = helix.sample(3); // Three seconds into playback
const endpoint = helix.at(1); // End of the path
```

This helix takes 12 seconds to travel 8 units along Z. At 3 seconds, `z` is 2.
Use `sample(seconds)` for looping playback. Use `at(phase)` to pick a point
along the path, from `0` at the start to `1` at the end, regardless of playback
direction.

Some motions, such as Lorenz, simulate movement one step at a time.
Call `step(seconds)` with the time since your last update, then read
`snapshot()`. [How motion timing works](./docs/motions.md#source-lifecycle-and-time)

### Schedule samples with `animate`

In a browser, display coordinates in an HTML element up to 30 times a second.

```ts
import { animate, createHelixMotion } from 'oscillate-wildly';

export function mountCoordinates(output: HTMLElement): () => void {
  const controller = animate(createHelixMotion(), ({ x, y, z }) => {
    output.textContent = [x, y, z].map(value => value.toFixed(2)).join(', ');
  }, { fps: 30 });

  return () => controller.dispose();
}
```

For a page with an `<output>` element, use
`const stop = mountCoordinates(document.querySelector("output")!)`.
Call `stop()` when you remove the element. See [timing and pause controls](./docs/integration.md#custom-playback-with-animate).

### Animate a DOM marker with an adapter

The DOM **adapter** moves an HTML element (the **marker**) inside a
container (the **viewport**).
Add the HTML below to your page, the CSS to `style.css`, and the TypeScript
to your browser entry file. Run the code after the elements exist.

```html
<div id="orbit" aria-hidden="true">
  <span id="dot"></span>
</div>
<button id="remove-orbit" type="button">Remove animation</button>
```

```css
#orbit {
  position: relative;
  width: min(100%, 24rem);
  height: 16rem;
  overflow: hidden;
  background: #eef2ff;
}
#dot {
  position: absolute;
  left: 0;
  top: 0;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: #4338ca;
}
```

```ts
import './style.css';
import { createEllipseMotion } from 'oscillate-wildly';
import { animateDom } from 'oscillate-wildly/dom';

const viewport = document.querySelector<HTMLElement>('#orbit')!;
const marker = document.querySelector<HTMLElement>('#dot')!;
const removeButton = document.querySelector<HTMLButtonElement>('#remove-orbit')!;

const controller = animateDom(
  { viewport, marker },
  createEllipseMotion({ periodSeconds: 6, inclination: Math.PI / 3 }),
);

removeButton.addEventListener('click', () => {
  controller.dispose(); // Release the animation before removing its target.
  viewport.remove();
  removeButton.disabled = true;
}, { once: true });
```

The dot orbits once every six seconds. The 60° tilt makes it grow as it
approaches and shrink as it moves away. **Remove animation** stops playback
and removes the container. If your device requests reduced motion, the dot
stays still.

## Choose a renderer

| Renderer | Good for | What you supply |
| --- | --- | --- |
| [DOM](./docs/integration.md#dom) | Move one styled HTML element | A container and a marker positioned with CSS |
| [SVG](./docs/integration.md#svg) | Draw sharp, scalable shapes, trails and paths | An SVG element and the shapes to move or draw |
| [Canvas 2D](./docs/integration.md#canvas-2d) | Draw dots, trails, paths or your own shapes | A canvas with a display size and pixel dimensions |
| [WebGL](./docs/webgl.md) | View a motion in 3D, leave a trail of dots or paint a ribbon | A dedicated canvas and, for 3D, a camera |

WebGL draws opaque shapes. Its camera uses **orthographic projection**, so
distance alone doesn't shrink objects. Marker size can vary to suggest depth.

## Choose and configure a motion

Import any of these functions from `oscillate-wildly`. The [motion reference](./docs/motions.md)
lists individual imports, options, defaults, valid ranges and sample fields.

| Function | What it draws | Common controls |
| --- | --- | --- |
| `createEllipseMotion` | A circle or oval | `periodSeconds`, `radiusX`, `radiusY`, `inclination` |
| `createRoseMotion` | A flower with looping petals | `periodSeconds`, `inclination` |
| `createLissajousMotion` | Interlacing loops | `periodSeconds`, `cyclesX`, `cyclesY`, `cyclesZ` |
| `createHelixMotion` | A coil along the Z axis | `periodSeconds`, `radius`, `length`, signed `turns` |
| `createVanderPolMotion` | An oscillation that settles into a loop | `timeScale`, `mu`, `inclination` |
| `createDuffingMotion` | A spring-like motion driven by a repeating force | `timeScale`, `damping`, `forcing`, `angularFrequency` |
| `createLorenzMotion` | A winding path around two lobes | `timeScale`, `sigma`, `rho`, `beta` |

The first four motions repeat. Set `phase` to choose a starting point and
`direction` to choose which way to travel. The last three are simulations.
Create a separate simulation for each animation.

For Ellipse, Rose and Van der Pol, `inclination` tilts the path around the
horizontal axis. Use radians in code (`Math.PI / 3` means 60°). In a flat
view the path gets shorter vertically as it tilts toward 90°.

## Fit and control the animation

Each adapter returns a **controller** (`RendererController`). Try these calls
one at a time in the dot example.

```ts
controller.pause();
controller.resume();
controller.reset();
controller.setFraming({ fit: 'contain', padding: 24 });
controller.setMarkerScale(false); // Keep the base marker size.
const paused = controller.isPaused();
```

- **Fit the path.** The default `contain` fit leaves 16 CSS pixels of padding,
  reduced to a quarter of the shorter side in viewports under 64 pixels.
  Increase it for large markers. Use `cover` to fill the area, allowing
  cropping. Set `framing.bounds` to fit a custom range.
- **Control playback.** Set `autoplay: false` to start paused or `fps` to limit
  how often the adapter draws. Hidden pages and reduced motion suspend playback
  even after `resume()`.
- **Pause offscreen.** Canvas 2D and WebGL do this by default. SVG supports
  `offscreen: true`. DOM has no offscreen setting.
- **Clean up.** Call `dispose()` before removing a marker or canvas or starting
  a new animation on it. In a component, do this when it leaves the page.

## Documentation

- [Documentation index](./docs/index.md)
- [Runnable quickstart](./docs/quickstart.md)
- [Integration, adapter options and lifecycle](./docs/integration.md)
- [Motion options and custom sources](./docs/motions.md)
- [Migration guide](./docs/migration.md)
- [WebGL options, cameras, lighting and paint](./docs/webgl.md)
- [Rendering implementation details](./docs/rendering-internals.md)
- [Run the interactive playground locally](./docs/development.md#run-the-playground)
- [Playground controls](./docs/playground.md)
- [Contributing and tests](./docs/development.md)

See the [playground source](https://github.com/phobetron/oscillate-wildly/tree/main/site)
for a complete app. Report problems or request features in the
[issue tracker](https://github.com/phobetron/oscillate-wildly/issues).
The library is [MIT licensed](./LICENSE).
