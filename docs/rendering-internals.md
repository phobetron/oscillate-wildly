# WebGL rendering internals

For setup and options, see the [WebGL reference](./webgl.md). This guide
explains where the renderer stores a drawing and what it recalculates on each
frame. The storage layouts are internal.

## Scene and resource ownership

The [controller](https://github.com/phobetron/oscillate-wildly/blob/main/src/webgl/controller.ts)
requests a dedicated WebGL 1 context with `{ alpha: true, depth: true, antialias: false }`.
The [renderer](https://github.com/phobetron/oscillate-wildly/blob/main/src/webgl/renderer.ts)
owns the graphics programs and buffers. Each frame it clears an offscreen
framebuffer, draws the scene there, then copies the color texture to the canvas.
A depth buffer tracks which surface is closest. At equal depth the last surface
drawn wins (`LEQUAL`). Blending is off.

CSS dimensions determine the view and marker sizes. The canvas's `width` and
`height` attributes set the pixel resolution. The adapter watches both sizes.
Changing the resolution reallocates the framebuffer's color and depth storage
and keeps the drawing.

## Coordinates and accumulated markers

The adapter projects the origin and one point along each axis to build a
matrix that maps positions to the screen. A vertex shader (a program on the
graphics processor) applies it to stored points.

In a flat view, the shader projects all three coordinates and uses a separate
visibility depth for clipping. Helix needs Z for its X/Z view, and Lorenz
needs it for Y/Z. With the built-in mappings, switching the camera on or off
preserves the full 3D positions. Each marker faces the camera and expands to
its radius in CSS pixels.

A marker uses six vertices, each with 11 floating-point values for position
(XYZ), corner (XY), color (RGB), shape, scaled radius and planar depth.
Storage grows in batches up to the sample limit.

- Adding or changing a marker normally uploads one slot with `bufferSubData`.
  Growing or restoring the buffer requires a larger upload.
- The circular buffer reuses the oldest slot when full. One or two draw calls
  put the markers in time order. Drawing cost grows with the number of markers,
  even when only one changes.
- A camera change updates the matrix. Lighting changes update the shader
  settings. Neither requires uploading the whole marker history.

## Trails and paint

**Trails** store 3D positions and planar depths. The CPU projects each
continuous section separately. The renderer builds triangles to keep the line
width fixed in CSS pixels, so rotating the camera can require a new upload.

**Paint** keeps a ribbon in 3D. At the start of each stroke the
[brush](https://github.com/phobetron/oscillate-wildly/blob/main/src/webgl/ribbon.ts)
converts the pixel radius into a width and two axes in the scene. The
calibration stays fixed as the camera moves. A square brush can leave a wider
diagonal stroke. A zero radius or a view with no drawable area lifts the brush.

Each new point extends the ribbon and moves its end cap. The starting cap
stays in place in pause mode. When trimming, the oldest surviving point gets
a new cap. Lifting the brush separates strokes even if their endpoints coincide.

The [paint renderer](https://github.com/phobetron/oscillate-wildly/blob/main/src/webgl/paint-renderer.ts)
stores 12 vertices per sample. Each has nine floats for position, color, local
XY and a circle flag, plus three floats in a separate buffer for surface
orientation. It uploads changed slots together where possible and the whole
buffer on growth or recovery. The sample limit bounds storage on the CPU and
GPU. One or two ranges draw the stroke in time order. Camera changes update
matrices without uploading the paint again.

## Lighting and normals

A **normal** is a direction perpendicular to a surface. It determines how much
light hits the surface and where highlights appear.

- **Markers and trails** use changes in screen depth to calculate normals
  when `OES_standard_derivatives` is available. Otherwise they use a flat
  normal facing the viewer. The shader selects the available depth precision
  and shades pixels before discarding those outside a circle so neighboring
  pixels can contribute to the calculation.
- **Paint** uses triangle normals weighted by area. The renderer blends these
  across connected segments and their caps. Strokes started in a flat view
  keep both caps parallel to that view. With a camera, the caps align with
  the adjacent ribbon segments. The shader rotates normals into camera coordinates, removes
  scaling and flips normals that face away so both sides catch light.
  This works without the extension.

The [lighting settings](https://github.com/phobetron/oscillate-wildly/blob/main/src/webgl/lighting.ts)
are copied and validated before graphics resources are allocated. The renderer
rescales direction components before normalizing them and limits intensities
to fit WebGL's minimum `mediump` precision.

Shading combines ambient light, directional light and highlights, then darkens
distant pixels using clipping depth. Setting directional intensity to zero
also removes highlights. A zero depth cue disables only the darkening.
The stored colors stay intact.

## Redraw and recovery boundaries

| Event | What happens |
| --- | --- |
| New frame | The adapter calls the configured mapping, position, depth and appearance functions. It sizes the marker or brush from the mapped point. A path break starts a separate trail or stroke. |
| Redraw at the same time | The latest marker can change. Deposited paint keeps its geometry and color. |
| `setLighting()` | The adapter redraws the cached scene without calling application code or adding samples. |
| `clear()` | The adapter discards the cached scene and drawing history. |
| Context loss | Playback pauses. On recovery, the adapter rebuilds the graphics resources from CPU history. It can reuse cached inputs for lighting changes or render afresh for a changed view. |
| `dispose()` | The adapter removes listeners, disconnects observers and releases graphics resources. |

See [playback and controller behavior](./integration.md#frame-callback-and-controller-reference)
for the rules shared by all adapters.
