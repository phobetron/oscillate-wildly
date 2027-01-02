# Playground controls

[Open the playground](https://phobetron.github.io/oscillate-wildly/) · [Run the playground locally](./development.md#run-the-playground) · [Library overview](../README.md)

Start with the WebGL helix. Open **Drawing history**, choose **Show trail**,
then drag the preview to see the coil from different angles. The playground supplies the controls.

**Keyboard controls**

- On the renderer tabs, use Left, Right, Home or End to move. Press Enter or
  Space to select a tab.
- On a settings heading, use Up, Down, Home or End to move. Press Enter or
  Space to open or close a section. You can keep several sections open.

## Renderer and motion

Choose WebGL, Canvas 2D, DOM or SVG, then pick a motion under **Motion source**.
Switching tabs keeps your chosen motion, shared settings and manual pause.

- **Initial phase** sets the starting point for Ellipse, Rose, Lissajous and
  Helix. Use `0` for the start, `0.5` for halfway or `1` for the end. Leave it
  blank to start at `0` in **Forward** or `1` in **Reverse**.
- **Helix** has separate **Radius**, **Length** and **Turns** controls.
  Change 4 turns to −4 to reverse the winding. **Direction** controls travel.
  Forward moves down the screen (+Z) in the **Front** view.
- For **Lissajous**, **Z cycles** changes depth and the dot's size in a flat
  view while keeping its X and Y coordinates.
- **Inclination (degrees)** tilts Ellipse, Rose and Van der Pol around the
  horizontal axis. Choose **Ellipse** with equal radii and the **Front** camera.
  Try 0° for a circle, 60° for half the height and 90° for a line. A negative
  angle swaps the near and far sides. The playground converts degrees to
  radians for the library.

Simulation controls set the starting values, speed and limits that trigger
a reset. See the [motion reference](./motions.md) for defaults and ranges.
Invalid input shows an explanation and keeps the last valid settings.

**Frame rate cap** limits how often the preview draws. Choose 15, 30 or 60
frames per second, or leave it **Uncapped**. Changing the cap, motion or its
parameters restarts the animation and preserves a manual pause.

## Framing and marker size

| Fit | Effect |
| --- | --- |
| **Contain** (default) | Fits the expected path with padding based on marker radius and scale. |
| **Cover** | Fills the preview and can crop the path. |
| **Stretch** | Fits each axis separately and can change the shape. |

Use **Zoom** and position to adjust the view. Override bounds to set the
visible X and Y ranges. Tilting keeps the framing steady. For DOM and SVG, **Overflow** lets you show or hide drawing outside
the container. Both canvas renderers clip at the canvas edge.

Under **Marker**, try the following settings while paused.

- **Constant marker size** keeps the base radius. Clear it to enable the size
  controls again.
- **Depth strength** changes how much the dot grows or shrinks. **Clamp marker
  scale** sets limits. For example, a maximum of `2` allows up to twice the
  base radius. Size settings leave the camera's visibility limits unchanged.
- **Marker color** follows the theme until you pick a color. WebGL paint
  and accumulated dots keep the colors they were drawn with.

## WebGL coordinates and camera

In **Projection and framing**, choose **3D coordinates** to orbit the path.
Drag with a mouse or one finger, or focus the preview and use the arrow keys.
Dragging continues outside the preview until you release or cancel. Select
**Front** or **Oblique** under **Camera** to return to a preset angle.

As you rotate, zoom stays fixed. The path can leave the frame and the
marker can change size with distance.
Enable **Lighting** under **Shading** to see how light falls on the drawing.
Rotating the camera preserves the drawing, playback time and pause state.

Most motions supply their own X, Y and Z coordinates. The Lorenz camera looks
toward `(0, 0, 27.5)`. For Duffing, the playground wraps the motion around a
cylinder. Displacement sets the radius, velocity sets the height and the
timing of the driving force sets the angle.

Choose **Planar** for a flat view with normal touch scrolling. The view stays
flat while you edit framing or parameters. Switching between flat and 3D
coordinates clears the drawing because the axes can change.

## Trails, accumulation and paint

**Tail length (samples)** sets how many points form the trail. Its duration
depends on how often the preview draws.

| Renderer | Drawing options |
| --- | --- |
| DOM | Move one styled element. |
| Canvas 2D and SVG | Show a trail, a full path, or both. **Show full path** is available for Ellipse, Rose, Lissajous and Helix. |
| WebGL | Choose **Current marker only**, **Show trail**, **Accumulate drawing** for individual dots or **Paint ribbon** for a connected stroke. |

Trail selection and length carry across Canvas 2D, SVG and WebGL. Changing the history
mode, sample limit or initial steps restarts the animation and preserves a
manual pause.

**Retained samples / paint limit** caps the number of dots or paint samples.
For paint, **Pause** (the default) disables **Resume** at the limit. Choose **Clear drawing**, then
**Resume** to continue from that point. **Trim oldest** keeps drawing and
drops the oldest paint.

**Initial steps** draws the ribbon in advance, on start and reset. Each step
takes 1/120 second of motion. Try `1200` for ten seconds. The range is 0 to
120,000, with a default of 0. **Pause** can
stop early at the limit. **Trim oldest** runs every step.

In **Planar** mode, the ribbon ends keep the brush shape even as a helix
turns. In 3D, rotating the view can turn a ribbon edge-on. Brush changes
affect future paint. Lighting can shade the whole ribbon without adding paint.
See the [WebGL reference](./webgl.md) for options and limits.

- **Pause** holds the current frame. You can adjust the view while paused.
- **Clear drawing** erases the WebGL drawing at the current time.
- **Reset** restarts the motion and can refill the paint limit.
- **Restore playground defaults** starts the default WebGL helix and restores
  the theme color.
