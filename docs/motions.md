# Motion reference

See the [library overview](../README.md) for a first example and the [integration guide](./integration.md) to start playback.

## Imports and factories

Each **factory** below creates a motion. Import it from `oscillate-wildly` or
the individual path. An **analytic** motion calculates a point for any time.
A **stateful** motion simulates movement one step at a time.

| Factory | Individual import path | Source kind |
| --- | --- | --- |
| [`createEllipseMotion`](#ellipse) | `oscillate-wildly/motions/ellipse` | Analytic |
| [`createRoseMotion`](#rose) | `oscillate-wildly/motions/rose` | Analytic |
| [`createLissajousMotion`](#lissajous) | `oscillate-wildly/motions/lissajous` | Analytic |
| [`createHelixMotion`](#helix) | `oscillate-wildly/motions/helix` | Analytic |
| [`createVanderPolMotion`](#van-der-pol) | `oscillate-wildly/motions/vander-pol` | Stateful |
| [`createDuffingMotion`](#duffing) | `oscillate-wildly/motions/duffing` | Stateful |
| [`createLorenzMotion`](#lorenz) | `oscillate-wildly/motions/lorenz` | Stateful |

**Reading the tables.** You can omit any option to use its default.
Numeric options must be finite (no `NaN` or infinity). Zero and negative
values are allowed unless restricted below. Invalid options throw `RangeError`.
Model units describe the path before the renderer converts it to pixels.

**TypeScript.** Each motion has option and sample types, such as
`EllipseOptions` and `EllipseSample`. Import shared types from the package
root or `oscillate-wildly/core`. Callbacks infer the sample type. To name it,
use `SampleOf<typeof motion>`. When choosing between Helix and Lorenz, check
`"phase" in sample` before reading the helix phase.

## Source lifecycle and time

| Task | Analytic curve (`kind: "analytic"`) | Simulation (`kind: "stateful"`) |
| --- | --- | --- |
| Read a point | `sample(seconds)` uses total elapsed time. The same time always gives the same point. | `snapshot()` reads the current state without advancing it. |
| Move along the path | Pass any finite time, including negative values. Or use `at(phase)` to pick a point from `0` to `1` independent of playback. | `step(seconds)` advances by the time **since the last step**. Use a finite, nonnegative interval. Zero has no effect. |
| Get the starting point | `sample(0)` uses the configured starting phase. | `reset()` restores the starting coordinates and model time. |

Both kinds expose `bounds`. Analytic curves also expose `periodSeconds`.

For a custom analytic curve, return the same fields from `sample()` and `at()`
if you share a mapping between the marker and a static path. Playback uses
`sample()` and the path uses `at()`.

A controller manages time for you. Each browser frame adds at most 50 ms.
The controller samples curves at the elapsed time and advances simulations
in steps of 1/120 second. Model time (`timeSeconds`) advances by the step
duration times `timeScale`. A flat view smooths movement between steps.

You can share a curve across controllers. Sharing an active simulation
throws an error. After disposal, a new controller can continue from its
current state. Use `controller.reset()` to restart both motion and playback time.
Calling `reset()` on the simulation alone leaves the playback clock running.

### Shared analytic options

Ellipse, Rose, Lissajous, and Helix accept `AnalyticMotionOptions`.

| Option | Default | Units and constraints |
| --- | --- | --- |
| `periodSeconds` | Varies by motion | Seconds to travel the full path. Must be positive. |
| `phase` | `0` for forward, `1` for reverse | Where to start along the path, from `0` to `1` inclusive. |
| `direction` | `"forward"` | `"forward"` moves toward phase `1`. `"reverse"` moves toward phase `0`. Playback loops at the end of the path. |

### Shared inclination

Ellipse, Rose, and Van der Pol accept `InclinationOptions`. Set `inclination` in radians to tilt the path around X (default `0`). For example, `Math.PI / 3` means 60°. An angle `i` maps `(x, y)` to `(x, y * cos(i), y * sin(i))`. Positive angles rotate +Y toward +Z.

At exact edge-on angles such as `Math.PI / 2` (90°), Y is zero. The flat view keeps the same framing bounds at every angle.

### Shared numerical parameters

Van der Pol, Duffing, and Lorenz accept these additional options.

| Option | Default | Units and constraints |
| --- | --- | --- |
| `timeScale` | `2.4` for Van der Pol and Duffing, `0.24` for Lorenz | How much model time passes per real second. Must be positive. |
| `runawayLimit` | `1_000_000` | Maximum absolute value of each coordinate computed by a simulation step. Must be positive. |

Each nonzero `step()` uses the midpoint method to estimate the next position. Large steps can reduce accuracy.

The source resets if a step computes a coordinate beyond ±`runawayLimit`, or if a coordinate or model time becomes nonfinite. Initial coordinates may exceed the limit. Finite coefficients can still produce unstable or unbounded paths.

## Samples and bounds

`MotionSample` has model coordinates `x` and `y` (`Point2D`) and an optional `pathSegment` to mark jumps. Spatial samples also have `z` (`Point3D`). Coordinates include any tilt. `AnalyticSample` adds `phase`. Individual motions add values such as angles or `timeSeconds`.

Read `frame.sample` for the model point, `frame.pose` for its display position and scale, or `frame.screen` for pixels. Use `mapSample` to set the pose and `markerScale` to adjust size variation. See [mapping samples](./integration.md#map-sample-coordinates).

By default, a WebGL camera uses model X, Y, and Z for built-in 3D motions. It derives `pose.scale` from the point's position along the view direction. Camera clipping distances control visibility independently. See the [WebGL guide](./webgl.md).

`bounds` is the fixed framing rectangle for the flat view. Motion can extend past it. Set `framing.bounds` in display coordinates to fit a changed path. In 3D, use the camera bounds and clipping distances.

## Ellipse

`createEllipseMotion(options?: EllipseOptions)` makes an oval orbit and returns `AnalyticMotion<EllipseSample>`. Equal radii give a circle before tilting.

| Option | Default | Units and constraints |
| --- | --- | --- |
| `periodSeconds` | `15` | Seconds per orbit. |
| `radiusX` | `1` | Horizontal radius in model units. Must be positive. |
| `radiusY` | `1` | Vertical radius in model units before tilting. Must be positive. |
| `inclination` | `0` | Tilt angle in radians about X. See [shared inclination](#shared-inclination). |

`EllipseSample` provides `phase`, `angleRadians`, `x`, `y`, and `z`. For angle `a = 2π * phase` and inclination `i`, the point is `(-radiusX * sin(a), radiusY * cos(a) * cos(i), radiusY * cos(a) * sin(i))`.

```ts
import { createEllipseMotion } from "oscillate-wildly";

const orbit = createEllipseMotion({ radiusX: 2, radiusY: 2, inclination: Math.PI / 3 });
const near = orbit.at(0);   // Approximately (0, 1, 1.732)
const far = orbit.at(0.5);  // Approximately (0, -1, -1.732)
```

The flat view draws X and Y and multiplies marker size by `1 + 0.5 * (z / radiusY)`. At zero inclination, the multiplier stays at `1`. At ±90° the orbit appears edge-on and the multiplier ranges from `0.5` to `1.5`. A WebGL camera can view the orbit from any direction. See [spatial drawing and projection](./webgl.md#spatial-drawing-and-projection).

Planar bounds are centered at the origin with half-width `radiusX` and half-height `radiusY`. Choose `contain` to fit while preserving proportions. `stretch` scales the axes independently and can distort the shape.

## Rose

`createRoseMotion(options?: RoseOptions)` traces a fixed petal pattern and returns `AnalyticMotion<RoseSample>`.

| Option | Default | Units and constraints |
| --- | --- | --- |
| `periodSeconds` | `15 * Math.PI` (about `47.12`) | Seconds per full pattern. |
| `inclination` | `0` | Tilt angle in radians about X. |

Sample fields are `phase`, `radialAngleRadians`, `petalAngleRadians`, and the tilted coordinates `x`, `y`, and `z`. The radial angle is `4π * phase` and the petal angle is `10π * phase`. The flat view draws X and Y and multiplies marker size by `1 + 0.5 * z`. Planar bounds are `[-1, 1] × [-1, 1]` at every inclination.

`createRoseMotion({ inclination: Math.PI / 3 })` tilts the rose by 60°, so it appears half as tall in the flat view.

## Lissajous

`createLissajousMotion(options?: LissajousOptions)` combines repeated back-and-forth motion along each axis into a closed curve. It returns `AnalyticMotion<LissajousSample>`.

| Option | Default | Units and constraints |
| --- | --- | --- |
| `periodSeconds` | `60` | Seconds per closed path. |
| `cyclesX` | `5` | Complete horizontal cycles per period. Positive safe integer. |
| `cyclesY` | `4` | Complete vertical cycles per period. Positive safe integer. |
| `cyclesZ` | `3` | Complete Z-axis cycles per period. Positive safe integer. |

Sample fields are `phase`, `xAngleRadians`, `yAngleRadians`, `zAngleRadians`, `x`, `y`, and `z`. Each angle completes its configured number of `2π` cycles per period. All coordinates lie in `[-1, 1]`, and `z = sin(zAngleRadians)`.

The flat view draws X and Y in bounds of `[-1, 1] × [-1, 1]`. It multiplies marker size by `0.625 + 0.375 * z`, which ranges from `0.25` to `1`. Change `cyclesZ` to vary how often the marker changes size along the same XY path.

## Helix

`createHelixMotion(options?: HelixOptions)` makes a coil and returns `AnalyticMotion<HelixSample>`.

| Option | Default | Units and constraints |
| --- | --- | --- |
| `periodSeconds` | `12` | Seconds to go from one end to the other. |
| `radius` | `1` | Radius of the coil in the XY plane. Must be positive. |
| `length` | `2` | Length of the coil along +Z. Must be positive. |
| `turns` | `4` | Number of turns in the coil. Accepts finite nonzero values, including fractions, as long as `2π * turns` is finite. Positive turns wind counterclockwise when looking from +Z toward the origin. |

Sample fields are `phase`, `angleRadians`, `x`, `y`, and `z`. X and Y trace a circle at angle `2π * turns * phase`, while `z = length * phase` moves along the coil's length. Change `direction` to play the same helix from its other end. Change the sign of `turns` to reverse the winding.

From the side, the coil looks like a wave. The flat view draws `(x, z)` in bounds of `[-radius, radius] × [0, length]`. It multiplies marker size by `0.625 + 0.375 * sin(angleRadians)`, which ranges from `0.25` to `1`.

`sample(seconds)` also returns a `pathSegment` that changes when playback jumps between endpoints. Connected trails and WebGL paint start a new segment at the jump. Static path helpers use `at(phase)` to draw the full open helix, including both endpoints.

## Van der Pol

`createVanderPolMotion(options?: VanderPolOptions)` models back-and-forth motion. Depending on the position, the oscillator can gain or lose energy. It returns `StatefulMotion<VanderPolSample>` and also accepts the [shared numerical parameters](#shared-numerical-parameters).

| Option | Default | Units and constraints |
| --- | --- | --- |
| `mu` | `1` | How strongly position affects energy gain or loss. |
| `initialX` | `1` | Starting position. |
| `initialY` | `1` | Initial velocity before tilt, in model units per unit of model time. |
| `inclination` | `0` | Tilt angle in radians about X. |

Sample fields are `timeSeconds`, `x` (displacement), `velocity` (before tilting), and `y` and `z` (velocity split across the tilted axes). Model time starts and resets at `0`.

The flat view draws `(x / 3, y / 3)`. The marker-size multiplier is `1 + 0.5 * clamp(z / 3, -1, 1)`, which limits it to `0.5` through `1.5`. The planar bounds have half-width `0.75` and half-height `1` at every inclination.

## Duffing

`createDuffingMotion(options?: DuffingOptions)` simulates an oscillator driven by a repeating force. It returns `StatefulMotion<DuffingSample>` and also accepts the [shared numerical parameters](#shared-numerical-parameters).

| Option | Default | Units and constraints |
| --- | --- | --- |
| `damping` | `0.25` | Positive values slow the motion. Negative values add energy. |
| `forcing` | `0.3` | Strength of the repeating push. |
| `angularFrequency` | `1` | How fast the forcing angle changes, in radians per model-time unit. Any finite number, including zero or negative values. |
| `initialX` | `0.2` | Starting position. |
| `initialY` | `-0.3` | Initial velocity, in model units per unit of model time. |

Sample fields are `timeSeconds`, `forcingPhaseRadians`, `x` (displacement), and `y` (velocity). The forcing angle is `angularFrequency * timeSeconds` and can pass beyond a full turn. Model time and forcing angle both start and reset at `0`.

The flat view draws `(x / 3, y / 3)` in fixed bounds of `[-0.55, 0.55] × [-0.35, 0.35]`. It multiplies marker size by `0.625 + 0.375 * sin(forcingPhaseRadians)`, which ranges from `0.25` to `1`. For a 3D view, see the [Duffing cylinder example](./webgl.md#spatial-drawing-and-projection).

## Lorenz

`createLorenzMotion(options?: LorenzOptions)` simulates the Lorenz system, which traces a butterfly-shaped path with the default settings. It returns `StatefulMotion<LorenzSample>` and also accepts the [shared numerical parameters](#shared-numerical-parameters).

| Option | Default | Units and constraints |
| --- | --- | --- |
| `sigma` | `10` | Scales how the difference between Y and X changes X. |
| `rho` | `28` | Controls the influence of X on Y alongside Z. |
| `beta` | `8 / 3` | Coefficient of the damping term for Z. |
| `initialX` | `18.89688574723792` | Starting model X coordinate. |
| `initialY` | `2.799477162418296` | Starting model Y coordinate. |
| `initialZ` | `53.555488125917094` | Starting model Z coordinate. |

Sample fields are `timeSeconds`, `x`, `y`, and `z`. Model time starts and resets at `0.4`. Reset restores the configured coordinates exactly.

The flat view uses Y for horizontal movement and Z for vertical movement. It draws `(2 * y / 55, 2 * z / 55 - 1)` in fixed bounds of `[-1, 1] × [-1, 1.1]`. Its marker-size multiplier is `0.625 + x / 80`, limited to `0.25` through `1`. A WebGL camera uses the model's X, Y, and Z by default.

## Custom motion sources

Implement `AnalyticMotion<S>` or `StatefulMotion<S>` from `oscillate-wildly/core`. Both are accepted by `MotionSource<S>`. Provide finite coordinates and bounds for the flat view. An analytic source should return the same sample for the same elapsed time and expose its path through `at(phase)`. A stateful source should advance on `step(realSeconds)`, keep its snapshot stable until the next step or reset, and restore its starting state in `reset()`.

This analytic source moves around a unit circle and can be passed to any adapter.

```ts
import type { AnalyticMotion, AnalyticSample } from "oscillate-wildly/core";

type CircleSample = AnalyticSample & { angleRadians: number };
const periodSeconds = 10;

function at(phase: number): CircleSample {
  if (!Number.isFinite(phase) || phase < 0 || phase > 1) {
    throw new RangeError("phase must be in [0, 1]");
  }
  const angleRadians = phase * 2 * Math.PI;
  return { phase, angleRadians, x: Math.cos(angleRadians), y: Math.sin(angleRadians) };
}

const circle: AnalyticMotion<CircleSample> = {
  kind: "analytic",
  bounds: { minX: -1, maxX: 1, minY: -1, maxY: 1 },
  periodSeconds,
  at,
  sample(seconds) {
    if (!Number.isFinite(seconds)) {
      throw new RangeError("seconds must be finite");
    }
    const wrapped = ((seconds % periodSeconds) + periodSeconds) % periodSeconds;
    return at(wrapped / periodSeconds);
  },
};

const { x, y } = circle.sample(0);
console.log(x, y); // 1, 0
```

If the motion jumps between points, include a numeric `pathSegment` on each sample. Keep it the same along each continuous part of the path and change it at each jump. Adapters skip smoothing across the jump, and connected drawing helpers begin a new segment. A closed curve such as the circle above can keep the same segment when it loops.
