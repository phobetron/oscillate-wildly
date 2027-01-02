# Migrating from 1.x to 2.0

Install the new major version with `pnpm add oscillate-wildly@2`. Update
motion types and drawing callbacks together. A sample is one point on a
path. You can read its coordinates directly, such as `sample.x`.

## Rename types and fields

| Previous API | Current API |
| --- | --- |
| `EllipseParams`, `EllipseState`, and corresponding types for other factories | `EllipseOptions`, `EllipseSample`, and corresponding option and sample types |
| `AnalyticMotionSource<State>` and `StatefulMotionSource<State>` | `AnalyticMotion<S>` and `StatefulMotion<S>`, where `S` is the flat sample type |
| `MotionSource<State>` and nested `MotionSample<State>` | `MotionSource<S>` and flat `MotionSample` |
| `motion.sample(time).state` or `motion.snapshot().state` | Use the returned sample directly to read model coordinates and fields |
| `motion.sample(time).pose` or `motion.snapshot().pose` | Use the adapter’s `frame.pose`. If you draw independently, see the flat-view formulas in the [motion reference](./motions.md). |
| `frame.state` | `frame.sample` for raw values |
| `frame.position` | `frame.screen` for CSS-pixel coordinates |
| `frame.pose.depth` or `frame.position.depth` | `frame.pose.scale` or `frame.screen.scale` for the marker-size multiplier |
| `depthStrength`, `minMarkerScale`, `maxMarkerScale` inside `markerScale` | `strength`, `min`, `max`. This applies to `setMarkerScale()` too. |
| Canvas callbacks and helpers with the context first | Use `render(frame, context)`, `renderCanvasMarker(frame, context, options?)`, `trail(frame, context)` and `path(frame, context)`. |

## Update drawing code

- Read model coordinates from `frame.sample`, display coordinates from
  `frame.pose` and pixels from `frame.screen`. Numerical samples keep
  `timeSeconds`. Duffing also keeps `forcingPhaseRadians`.
- Move custom display coordinates and effects into the adapter's
  `mapSample(sample)`. Canvas paths use it automatically. Pass it to
  `createSvgStaticPath` too for a matching SVG path.
- Use `frame.projectSample(sample)` to map, scale and project another sample.
  Use `frame.project(pose)` for a point already in display coordinates.
- Set `markerScale: false` or call `controller.setMarkerScale(false)` for a
  constant size. With `{ strength: 0 }`, explicit size limits still apply.
- The default fit is `"contain"` with up to 16 CSS pixels of [padding](./integration.md#shared-framing-and-marker-size). Use
  `framing: { fit: "cover" }` to keep the previous fill behavior or
  `framing: { padding: 0 }` to fit the whole path without the inset.

## Update playback and controller types

Import `AnimationController` for `animate` or `RendererController` for shared
adapter controls from the package root. `RendererController` extends
`AnimationController`. `WebGLController` extends `RendererController`.

Remove the SVG and WebGL `platform` option. All adapters use the browser clock
and observers. For tests, control the clock in your fixture. With your own
clock, use `sample(seconds)` or `step(deltaSeconds)` and `snapshot()`.

For analytic curves, `state.elapsedSeconds` used to wrap each cycle. With
the default forward playback, use `sample.phase * motion.periodSeconds`
for that value. With a custom start or direction, this gives the position
along the path in seconds. For total playback time, use `frame.elapsedSeconds`
or the second argument to `animate`'s callback. The `fps` cap uses active
browser time. Each browser frame advances the simulation by at most 50 ms.

Custom analytic motions must implement `at(phase)` for the whole path from
0 to 1, independent of playback settings. Samples include `phase` and any
motion-specific angles. Analytic motions have no `reset()` method. Use
`sample(0)` for the configured start. Stateful
motions implement `snapshot()`, `step(seconds)` and `reset()`. Call
`controller.reset()` to restart playback.

## Check the appearance of each motion

**Ellipse.** The sample's `z` is a coordinate. The old `state.z` controlled
size. In a flat view at zero tilt, X and Y are unchanged and size stays constant. Try
`inclination: Math.PI / 3` for 60°. Read `frame.pose.scale` for the multiplier.
To reproduce the old size in a custom renderer, use
`0.5 + Math.abs(Math.cos(sample.angleRadians / 2))`.

**Rose and Van der Pol.** Both support `inclination` in radians and expose
`z`. Van der Pol's `sample.velocity` gives the unrotated velocity. Its
`sample.y` gives the vertical component after tilt. Set the starting velocity
with `initialY`. All three tilted motions keep their untilted bounds. Use
`framing.bounds` for a tighter fit.

**Helix.** Replace `rotationDirection` with signed `turns`. Use a negative
value for clockwise winding viewed from +Z. Set `length: Math.abs(turns) / 2`
to match the earlier length. Remove the `HelixRotationDirection` and
`HelixFlowDirection` type imports.

`direction: "reverse"` runs the whole path backward, including the rotation.
To reproduce `flowDirection` while keeping the rotation unchanged, use
forward playback and return these coordinates from `mapSample` in a flat view.

| Previous flow | Display coordinates for a sample `s` |
| --- | --- |
| `top-to-bottom` | Use the default mapping |
| `bottom-to-top` | `{ x: s.x, y: length - s.z }` |
| `left-to-right` | `{ x: s.z, y: s.x }` |
| `right-to-left` | `{ x: length - s.z, y: s.x }` |

For horizontal travel at the default radius, set `framing.bounds` to
`{ minX: 0, maxX: length, minY: -1, maxY: 1 }`. A custom mapping also
replaces the size cue. Return `scale: 0.625 + 0.375 * s.y` to keep it at
that radius. Move `fadeFraction` out of the motion options. For a fade in
DOM, SVG or Canvas, return `opacity: Math.min(1, s.phase / f, (1 - s.phase) / f)`
from the mapping, where `f` is the old fade fraction.

**WebGL.** With a camera, all built-ins except Duffing supply XYZ automatically.
If you always use a camera and the default mapping, remove callbacks that
simply return those coordinates. Use `frame.sample`
in custom `position` callbacks. Marker and brush size follow the point drawn.
Custom spatial sources, `mapSample` and a 3D Duffing mapping use the camera
target and bounds as the size reference.

To keep a custom size cue in 3D, set `markerScale: false` and multiply
the radius by your cue inside `marker(frame)`. For flat helix and Lorenz
views, world lighting now follows the motion’s axes. To keep the old flat
lighting for a world direction `[x, y, z]`, use `space: "view"` and
`direction: [x, -y, -z]` under `lighting.directional`.

See the [motion reference](./motions.md) and [integration guide](./integration.md)
for examples.
