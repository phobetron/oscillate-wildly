# Playground controls

[Open the playground](https://phobetron.github.io/oscillate-wildly/) · [Run the playground locally](./development.md#run-the-playground) · [README](../README.md)

The playground demonstrates library integration and lets you compare renderers.
Its controls and camera interaction belong to the example application; importing
the library does not create a user interface.

Open a settings section to edit it in place. Multiple sections can stay open.
Use Up and Down to move between section headings, Home and End to jump to
the first or last heading, and Enter or Space to expand or collapse one.

## Renderer and motion

Select WebGL, Canvas 2D, DOM or SVG. Arrow keys, Home and End move focus between
renderer tabs; Enter or Space activates the focused tab. An explicitly selected
motion and shared configuration persist when switching renderers, including a
manual pause. **Restore playground defaults** clears those choices and starts
the default WebGL animation again.

The preview uses a neutral background. **Marker color** follows the current
theme until you choose a color. **Restore playground defaults** switches back
to the theme color. Existing WebGL paint and accumulated markers retain the
colors they were drawn with.

The motion controls expose factory parameters, including numerical initial
conditions, model speed and runaway limits. Changing the motion or its equation
parameters restarts it while preserving manual pause. Invalid changes show
an explanation beside the affected control and preserve the current animation
and committed settings. Defaults and valid ranges are
listed in the [motion reference](./motions.md).

Helix rotation and flow are independent. Their flow names match the planar view
and the WebGL **Front** camera. Flow changes select a matching camera preset;
orbiting can change the apparent direction on screen. Lissajous **Z cycles**
changes model Z and marker size without changing its XY trajectory.

## Framing and marker size

**Contain** is the playground's default fit; the library itself defaults to
**Cover**. Zoom, offsets and custom bounds determine the visible region.
DOM/SVG viewport dimensions and overflow are host layout settings. Canvas
surfaces clip their output by design.

**Depth strength** and optional size clamps adjust the motion's size cue. They
do not change camera clipping depth. Rose and Van der Pol have no native size
variation, so strength is disabled for them; clamps can still set a constant
size. Appearance and framing changes redraw a paused frame without advancing
motion. Invalid changes preserve the current animation.

## WebGL coordinates and camera

Lissajous, Helix, Lorenz and Duffing offer **3D coordinates**. The first three
use model XYZ positions. Duffing uses a continuous phase-space mapping:
displacement controls a positive cylinder radius, velocity controls height,
and forcing phase determines the angle. It is a visualization chosen by the
example, not a built-in physical Z coordinate.

Choose **Planar** to use the motion's planar pose. A selected planar view persists
through framing and parameter edits. Changing coordinate mapping clears retained
drawing because old positions belong to a different coordinate system.

Drag with a mouse or one finger, or focus the canvas and use arrow keys, to orbit.
Dragging continues outside the canvas until release or cancellation. Planar
mode retains normal touch scrolling. Camera presets restore a known view;
camera changes preserve motion time, pause state and retained world geometry.
Projection remains orthographic and does not auto-fit the trajectory.

## Trails, accumulation and paint

Canvas 2D and SVG can show a bounded trail and, for analytic motions, a complete
path. DOM has neither helper. WebGL lets you choose one drawing mode at a time:
current marker, connected trail, retained individual markers, or ribbon paint.
The trail selection and sample length are shared with Canvas 2D and SVG.

**Tail length (samples)** controls the retained history, not wall-clock duration.
**Retained samples / paint limit** bounds accumulated markers or painted samples.
Paint defaults to **Pause** at the limit, preserving the whole stroke. **Trim
oldest** keeps motion running and removes the oldest paint. **Resume** is
disabled while paint is paused at capacity. Clearing allows motion to resume at
the existing time. Reset restarts the motion and may refill the budget if
initial steps are configured.

**Initial steps** adds fixed 1/120-second motion steps after the starting sample
when ribbon paint starts or resets. The playground accepts 0 to 120,000 steps
and defaults to 0. **Pause** stops the prefill when the sample budget fills.
**Trim oldest** runs all the steps and keeps the newest samples.

Paint retains its deposited positions, styles and surface orientation. Camera
orbit reprojects it, so a surface can turn edge-on. Brush changes affect future
paint; they do not recolor old deposits. Lighting shades the retained base colors
without changing motion or adding samples. See the [WebGL reference](./webgl.md)
for exact library options and limits.

Changing a history mode, its sample budget, or the initial steps remounts the
example's animation and preserves a manual pause.
**Clear drawing** discards retained WebGL geometry at the current motion time.
**Pause**, **Reset**, and **Restore playground defaults** are separate actions.
