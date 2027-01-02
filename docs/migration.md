# Migrating to flat motion samples

Update motion types and drawing callbacks together. A sample is one point
on a path. You can read its coordinates directly, such as `sample.x`.

## Rename types and fields

| Previous API | Current API |
| --- | --- |
| `EllipseParams`, `EllipseState`, and corresponding types for other factories | `EllipseOptions`, `EllipseSample`, and corresponding option and sample types |
| `AnalyticMotionSource<State>` and `StatefulMotionSource<State>` | `AnalyticMotion<S>` and `StatefulMotion<S>`, where `S` is the flat sample type |
| `MotionSource<State>` and nested `MotionSample<State>` | `MotionSource<S>` and flat `MotionSample` |
| `motion.sample(time).state` or `motion.snapshot().state` | Use the returned sample directly to read model coordinates and fields |
| `frame.state` | `frame.sample` for raw values |
| `frame.position` | `frame.screen` for CSS-pixel coordinates |
| `pose.depth` or `screen.depth` | `pose.scale` or `screen.scale` for the marker-size multiplier |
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

Read playback time from `frame.elapsedSeconds` or the second argument to
`animate`'s callback. The `fps` cap uses active browser time. Each browser
frame advances the simulation by at most 50 ms.

Custom analytic motions must implement `at(phase)` for the whole path from
0 to 1, independent of playback settings. Samples include `phase` and any
motion-specific angles. Use `sample(0)` for the configured start. Stateful
motions implement `snapshot()`, `step(seconds)` and `reset()`. Call
`controller.reset()` to restart playback.

## Check the appearance of each motion

**Ellipse.** The sample's `z` is a coordinate. The old `state.z` controlled
size. At zero tilt, X and Y are unchanged and size stays constant. Try
`inclination: Math.PI / 3` for 60°. Read `frame.pose.scale` for the multiplier.
To reproduce the old size in a custom renderer, use
`0.5 + Math.abs(Math.cos(sample.angleRadians / 2))`.

**Rose and Van der Pol.** Both support `inclination` in radians and expose
`z`. Van der Pol's `sample.velocity` gives the unrotated velocity. Its
`sample.y` gives the vertical component after tilt. Set the starting velocity
with `initialY`. All three tilted motions keep their untilted bounds. Use
`framing.bounds` for a tighter fit.

**Helix.** Negative `turns` winds clockwise when viewed from +Z. Set
`length: Math.abs(turns) / 2` to match the earlier length. Use
`direction: "reverse"` to start at the other end. For horizontal travel,
rotate the view in your renderer or WebGL camera. Remove `fadeFraction`.
For a Canvas fade, return `opacity` based on `frame.sample.phase` from
`marker(frame)`.

**WebGL.** With a camera, all built-ins except Duffing supply XYZ automatically.
Remove callbacks that simply return those coordinates. Use `frame.sample`
in custom `position` callbacks. Marker and brush size follow the point drawn.
Custom spatial sources, `mapSample` and a 3D Duffing mapping use the camera
target and bounds as the size reference.

See the [motion reference](./motions.md) and [integration guide](./integration.md)
for examples.
