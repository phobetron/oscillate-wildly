# Motion API impact

## Canvas cache and WebGL recovery fixes

Compared with the reviewed build below, the controller now copies framing
and its bounds on setup and each `setFraming()` call. Ordinary Canvas draws
still reuse the cached path. Deferring a view change invalidates stale WebGL
inputs. Restoring a cleared canvas skips the sample mapper.

### Memory and performance

Retained DOM frames remained about **472 bytes each** over 100,000 frames.
Both paint modes still used **6,912,000 bytes** of CPU typed arrays at 12,000
samples, with identical vertices and normals. These measurements exclude GPU
memory and do not estimate the cost of each controller’s settings copy.

CPU microseconds per simulated 60 Hz tick, median and range over seven
alternating runs of 240,000 ticks after 48,000 warmup ticks on an Apple M1 Max
with Node 26.15.1. All frame counts and checksums matched.

| Workload | Reviewed | Updated |
| --- | ---: | ---: |
| `animate` | 0.239 (0.235–0.240) | 0.235 (0.228–0.238) |
| `animate` at 30 fps | 0.199 (0.196–0.204) | 0.195 (0.191–0.198) |
| DOM custom render | 0.350 (0.349–0.378) | 0.359 (0.357–0.372) |
| Canvas custom marker | 0.395 (0.388–0.400) | 0.398 (0.390–0.402) |
| Canvas marker and cached 128-segment path | 1.678 (1.611–1.683) | 1.662 (1.606–1.688) |
| DOM custom mapping and 16 extra projections | 1.346 (1.288–1.373) | 1.366 (1.316–1.410) |

All CPU ranges overlapped. The stubs measure steady playback with fixed
framing. They exclude rasterization and the resampling triggered by an explicit
framing update. In Chromium 153.0.8010.12 with ANGLE Metal, orbiting WebGL
marker medians changed by −0.5% to +0.8%. The 128-point ellipse trail went
from 127.38 to 128.52 µs/frame (+0.9%). The WebGL runs measure ordinary
drawing. Regression tests separately verify recovery behavior.

### Shipped size

Gzip bytes for tree-shaken ES2022 bundles with esbuild 0.28.2 and gzip level 9.
All measured motion-only imports were unchanged.

| Imports | Reviewed | Updated | Change |
| --- | ---: | ---: | ---: |
| All root exports | 4,415 | 4,417 | +2 |
| Ellipse + `animate` | 2,142 | 2,144 | +2 |
| Ellipse + DOM | 3,988 | 4,043 | +55 |
| Ellipse + Canvas marker | 4,027 | 4,082 | +55 |
| Ellipse + Canvas path | 4,391 | 4,450 | +59 |
| Ellipse + SVG marker | 4,672 | 4,725 | +53 |
| Ellipse + Canvas trail | 4,474 | 4,529 | +55 |
| Ellipse + SVG trail | 5,133 | 5,193 | +60 |
| Helix + WebGL marker | 16,919 | 16,973 | +54 |
| Ellipse + WebGL marker | 16,957 | 17,007 | +50 |
| Rose + WebGL marker | 16,947 | 16,998 | +51 |
| Van der Pol + WebGL marker | 16,979 | 17,030 | +51 |
| Duffing + WebGL marker | 16,897 | 16,946 | +49 |
| Helix + WebGL paint | 14,513 | 14,580 | +67 |

To reproduce, use the [review comparison commands](#reproduce-the-review-comparison)
with `before=tmp/impact/review-fixes/node_modules/oscillate-wildly/dist` and
the current build. The local baseline archive has SHA-256
`c373abfb1471dbd75b32c5e5354257b74ac51cb32805b726986c307a2334a0ea`.

## Review fixes

The baseline is the local build after test separation, immediately before the
review fixes. Both builds ran on an Apple M1 Max with Node 26.15.1. All measured
motion-only imports and the ellipse with `animate` stayed the same size.

### Playback and rendering

CPU time in microseconds per simulated 60 Hz tick. Each cell gives the median
and full range across seven runs of 240,000 ticks after 48,000 warmup ticks.
Build order alternated. The DOM and Canvas targets are stubs, so these numbers
exclude layout, rasterization and presentation.

| Workload | Before review | Updated | Change |
| --- | ---: | ---: | ---: |
| `animate` | 0.240 (0.237–0.243) | 0.235 (0.229–0.239) | −2.2% |
| `animate` at 30 fps | 0.199 (0.195–0.202) | 0.197 (0.193–0.198) | −0.9% |
| DOM custom render | 0.347 (0.345–0.356) | 0.357 (0.351–0.367) | +3.0% |
| Canvas custom marker | 0.387 (0.381–0.397) | 0.400 (0.393–0.403) | +3.5% |
| Canvas marker and cached 128-segment path | 2.314 (2.305–2.332) | 1.592 (1.578–1.601) | −31.2% |
| DOM custom mapping and 16 extra projections | 1.260 (1.252–1.266) | 1.312 (1.302–1.355) | +4.1% |

The cached path now checks the projection function’s identity, avoiding two
projections and a string allocation on every draw. Path line counts, frame
counts and checksums matched. The remaining adapter increases were 0.010–0.052
µs per tick. The standalone playback code did not change at runtime, so small
changes there give an indication of measurement variation.

In Chromium 153.0.8010.12 with ANGLE Metal, the seven orbiting WebGL marker
medians changed by −0.5% to +0.4%. The ellipse with a 128-point trail changed
from 129.42 to 128.31 µs/frame (−0.9%). All ranges overlapped. Each case used
seven 600-frame batches after two warmup batches at 1024 × 768. These timings
include GPU synchronization and do not measure ribbon paint speed.

### Memory and shipped size

Retaining 100,000 DOM frames cost about **472 bytes per frame** in both builds.
At 12,000 samples both paint modes still use **6,912,000 bytes** of CPU typed
arrays. This excludes JavaScript object overhead and GPU memory. The direct
spatial brush check matched vertices and normals byte for byte, including
small budgets and broken strokes. Planar brush caps intentionally keep their
shape in the starting view. Separate WebGL tests check both brush shapes and
both retention policies.

Tree-shaken ES2022 bundles in gzip bytes, using esbuild 0.28.2 and gzip level 9.

| Imports | Before review | Updated | Change |
| --- | ---: | ---: | ---: |
| All root exports | 4,407 | 4,415 | +8 |
| Ellipse + `animate` | 2,142 | 2,142 | 0 |
| Ellipse + DOM | 3,883 | 3,988 | +105 |
| Ellipse + Canvas marker | 3,924 | 4,027 | +103 |
| Ellipse + Canvas path | 4,368 | 4,391 | +23 |
| Ellipse + SVG marker | 4,572 | 4,672 | +100 |
| Ellipse + Canvas trail | 4,374 | 4,474 | +100 |
| Ellipse + SVG trail | 5,032 | 5,133 | +101 |
| Helix + WebGL marker | 16,862 | 16,919 | +57 |
| Ellipse + WebGL marker | 16,897 | 16,957 | +60 |
| Rose + WebGL marker | 16,888 | 16,947 | +59 |
| Van der Pol + WebGL marker | 16,916 | 16,979 | +63 |
| Duffing + WebGL marker | 16,835 | 16,897 | +62 |
| Helix + WebGL paint | 14,475 | 14,513 | +38 |

### Reproduce the review comparison

For this historical comparison, use the reviewed distribution in
`tmp/impact/review-fixes/node_modules/oscillate-wildly/dist` in place of
the current `dist` in the benchmark commands. The pre-review archive in
`tmp/impact/cleanup-consumer/` has SHA-256
`c8262f115dcd753eb3cc87c8fcfcd821f298e8ed2eb7aa1bca39172a0d12a2d2`.
The archive is local and is distinct from npm version 1.9.0. Set `before`
to its extracted `dist` directory if stored elsewhere.

```sh
pnpm build
before=tmp/impact/cleanup-consumer/node_modules/oscillate-wildly/dist
node scripts/measure-dx-impact.mjs "$before" dist 7 --dx \
  --playback animate --playback 'animate 30 fps' --playback 'DOM custom render' \
  --playback 'Canvas custom marker' --playback 'Canvas cached path' \
  --playback 'DOM custom mapping and project 16 samples'
node scripts/measure-camera-impact.mjs "$before" dist --dx
node scripts/measure-paint-impact.mjs "$before" dist
```

## Test separation before review

The comparison here starts with the local DX build described below. The pre-review build uses one browser scheduler, with clocks and observer substitutes confined to tests and benchmarks. SVG and WebGL no longer accept a `platform` option. Both paint modes now write directly into the buffers used for rendering.

### Shipped size

Tree-shaken ES2022 bundles measured with esbuild 0.28.2 and gzip level 9. Individual motion imports were unchanged.

| Imports | DX gzip bytes | Pre-review gzip bytes | Change |
| --- | ---: | ---: | ---: |
| All root exports | 4,709 | 4,407 | −302 |
| Ellipse + `animate` | 2,439 | 2,142 | −297 |
| Ellipse + DOM | 4,188 | 3,883 | −305 |
| Ellipse + Canvas marker | 4,218 | 3,924 | −294 |
| Ellipse + SVG marker | 4,862 | 4,572 | −290 |
| Ellipse + Canvas trail | 4,657 | 4,374 | −283 |
| Ellipse + SVG trail | 5,320 | 5,032 | −288 |
| Helix + WebGL marker | 17,726 | 16,862 | −864 |
| Ellipse + WebGL marker | 17,757 | 16,897 | −860 |
| Rose + WebGL marker | 17,750 | 16,888 | −862 |
| Van der Pol + WebGL marker | 17,773 | 16,916 | −857 |
| Duffing + WebGL marker | 17,694 | 16,835 | −859 |
| Helix + WebGL paint | 15,285 | 14,475 | −810 |

### Storage and timing

For a continuous stroke filling the default 12,000-sample budget, append-only paint's CPU typed arrays fell from **8,639,856 to 6,912,000 bytes**. Removing two duplicate arrays of 18 floats per connector saves 144 bytes × 11,999 connectors, or **1.65 MiB**. Rolling paint stayed at 6,912,000 bytes. These figures exclude JavaScript object overhead and GPU memory. The interleaved vertices and normals matched byte for byte in both modes, including small budgets with broken strokes. Retained DOM frames remained about 472 bytes each.

Median CPU microseconds per simulated scheduler tick, with seven-run minimum–maximum ranges, using the same fixed viewport and callback workload as the DX comparison. All frame counts and checksums matched.

| Case | DX | Pre-review |
| --- | ---: | ---: |
| `animate` | 0.236 (0.232–0.237) | 0.228 (0.221–0.231) |
| `animate` at 30 fps | 0.191 (0.190–0.195) | 0.188 (0.185–0.189) |
| DOM custom render | 0.347 (0.346–0.353) | 0.343 (0.341–0.354) |
| Canvas custom marker | 0.385 (0.382–0.387) | 0.375 (0.370–0.378) |

In Chromium on Apple M1 Max Metal, seven-run medians for the seven orbiting WebGL marker cases changed by −0.4% to +0.9%. The 128-point ellipse trail went from 129.25 to 129.73 µs/frame. These are batch timings including draw submission and synchronization. The comparison measures paint storage and geometry equivalence only, with no claim about paint frame rate.

For the comparison, use the local DX archive at `tmp/impact/dx-consumer/oscillate-wildly-1.9.0.tgz` (SHA-256 `4d3683be387489acc221124f717167922eeac26672ddbaa9b6f4a2671c594035`) and the pre-review distribution. Run the three commands above with the extracted DX and pre-review `dist` directories, in that order. The archived builds are local artifacts, separate from the published 1.9.0 package.

## DX update before test separation

**Spatial** is the preserved local 1.9.0 package immediately before the DX changes. **DX** is the revised build with `frame.projectSample(sample)`, optional `mapSample`, `scale` on poses, declarative marker sizing, default contain framing, and frame-first Canvas callbacks. Both use the same locked development dependencies. The older 1.9.0 comparison below refers to commit `518d2d0`.

On the Apple M1 Max (macOS arm64, Node 26.15.1), retained DOM frames fell from **616 to 472 bytes each (23.3%)**. Model samples used the same memory, and median sampling throughput moved by less than 1% in every case. The simulated DOM and Canvas marker CPU medians were also within 1%.

The corrected custom mapping workload used **8.2% less CPU time** in DX across the complete adapter tick, including the live marker and 16 additional projections. Configuring scale strength and clamps took **19.9% more CPU time** than manually applying equivalent clamps in Spatial, an increase of **0.271 µs per tick** across all 16 projections. The DX mapper validates the scale and copies the pose when its scale changes.

The full root bundle shrank by **52 bytes gzipped**. Measured 2D adapter bundles grew by **83–89 bytes**, and WebGL bundles grew by **315–353 bytes**.

### Motion sampling and retained heap

Retained heap is median bytes per model sample, rounded to the nearest byte, after forcing garbage collection with 200,000 live samples. Throughput is millions of operations per CPU second, with seven-run minimum–maximum ranges in parentheses. See the historical sampling section for the analytic and fixed-step numerical workloads.

| Motion | Spatial bytes | DX bytes | Spatial M ops/s | DX M ops/s | Throughput change |
| --- | ---: | ---: | ---: | ---: | ---: |
| Ellipse | 128 | 128 | 27.23 (26.78–27.29) | 27.17 (26.90–27.29) | -0.2% |
| Ellipse, inclined 60° | 144 | 144 | 26.93 (26.52–26.97) | 26.93 (26.55–26.96) | 0.0% |
| Rose | 152 | 152 | 22.12 (21.99–22.15) | 22.12 (21.63–22.15) | 0.0% |
| Rose, inclined 60° | 168 | 168 | 22.01 (21.92–22.02) | 21.92 (21.20–22.00) | -0.4% |
| Lissajous | 192 | 192 | 21.46 (20.19–21.62) | 21.47 (20.29–21.64) | 0.0% |
| Helix | 152 | 152 | 25.45 (25.13–25.51) | 25.40 (24.92–25.50) | -0.2% |
| Van der Pol | 128 | 128 | 10.22 (10.06–10.26) | 10.15 (10.04–10.24) | -0.7% |
| Van der Pol, inclined 60° | 144 | 144 | 10.14 (9.66–10.22) | 10.16 (9.63–10.21) | +0.2% |
| Duffing | 120 | 120 | 6.15 (5.99–6.18) | 6.14 (5.82–6.18) | -0.1% |
| Lorenz, snapshot only | 120 | 120 | 112.95 (110.50–113.35) | 112.43 (109.84–112.96) | -0.5% |
| Lorenz, step and snapshot | 120 | 120 | 8.00 (7.94–8.05) | 7.96 (7.85–8.01) | -0.5% |

The DOM callback also retained 100,000 complete frames at a fixed viewport before forcing garbage collection. Median marginal heap per retained frame was **616 bytes for Spatial and 472 bytes for DX**. The pre-DX controller creates a viewport object and `project` closure for each frame. The revised controller shares the viewport and both projection closures while the view stays stable. The backing array is excluded from both memory tests. Retaining frames across many view changes can also retain multiple projection contexts.

### Adapter and playback CPU time

CPU and wall time in microseconds per simulated 60 Hz scheduler tick, median and range. Each run drives 240,000 ticks with a 60° ellipse. The adapters use fixed contain framing and explicit bounds in both builds so the timing comparison holds the geometry constant. The DOM target and Canvas context are stubs. The Canvas case calls the supplied marker helper from the custom callback.

| Workload | Spatial CPU | DX CPU | CPU change | Spatial wall | DX wall |
| --- | ---: | ---: | ---: | ---: | ---: |
| `animate` | 0.236 (0.229–0.242) | 0.238 (0.231–0.247) | +1.0% | 0.152 (0.147–0.157) | 0.152 (0.152–0.163) |
| `animate` 30 fps | 0.190 (0.188–0.192) | 0.195 (0.193–0.201) | +2.5% | 0.105 (0.105–0.106) | 0.110 (0.109–0.114) |
| `animate` ×8 | 1.001 (0.993–1.074) | 1.035 (1.031–1.053) | +3.4% | 0.915 (0.908–0.979) | 0.948 (0.946–0.961) |
| DOM custom render | 0.353 (0.348–0.361) | 0.356 (0.352–0.361) | +0.8% | 0.242 (0.238–0.247) | 0.246 (0.244–0.249) |
| DOM default marker | 0.650 (0.605–0.664) | 0.652 (0.637–0.655) | +0.3% | 0.460 (0.448–0.469) | 0.454 (0.448–0.455) |
| Canvas custom marker | 0.396 (0.395–0.432) | 0.392 (0.388–0.397) | -0.9% | 0.269 (0.267–0.303) | 0.269 (0.267–0.270) |
| DOM project 16 samples | 1.384 (1.369–1.407) | 1.360 (1.336–1.405) | -1.7% | 1.236 (1.225–1.260) | 1.226 (1.209–1.264) |
| DOM custom mapping and project 16 samples | 1.377 (1.372–1.421) | 1.264 (1.250–1.334) | −8.2% | 1.204 (1.201–1.245) | 1.110 (1.097–1.156) |
| DOM project 16 samples with scale clamps | 1.362 (1.358–1.395) | 1.633 (1.606–1.646) | +19.9% | 1.215 (1.210–1.245) | 1.494 (1.467–1.500) |

The uncapped single-controller cases deliver 240,000 frames including the initial frame. The 30 fps cap delivers 120,000. The eight-controller scenario delivers 1.92 million frames through the same 240,000 scheduler ticks in each build. The frame counts and request counts are checked in every run.

The projection cases additionally project 16 precomputed motion samples per delivered frame. Spatial manually creates equivalent presentation poses before `frame.project(pose)`. DX calls `frame.projectSample(sample)`, which selects the built-in or custom mapper and applies the configured marker scale. The custom mapper scales model coordinates and derives marker size from Z. The clamp case applies the same strength and limits in both builds. These benchmarks exclude real DOM styling, layout, Canvas rasterization and application work outside the callback.

The custom mapping row was rerun for review. Spatial also projects the live sample manually in its callback, while DX supplies the mapped `frame.screen`. Both runs verify the live coordinates and scale separately from the 16 other projections. This compares the two complete ways of producing the same output. It does not isolate the cost of `projectSample`.

### WebGL camera rendering

WebGL 1 headless Chromium 153.0.8010.12 rendered at 1024 × 768 with ANGLE on the Apple M1 Max Metal backend. Both builds use the same orbit and camera bounds. The single-marker cases use default marker scaling and lighting, including a mapped cylinder for Duffing. An additional inclined ellipse case keeps a 128-point trail at a three-pixel width. Each run checks callback count, WebGL error state and final marker visibility.

| Motion | Spatial µs/frame | DX µs/frame | Wall time change |
| --- | ---: | ---: | ---: |
| Ellipse | 98.8 (98.2–100.2) | 99.2 (98.3–100.1) | +0.4% |
| Helix | 99.4 (98.7–100.0) | 99.5 (98.7–100.1) | +0.2% |
| Lissajous | 99.3 (98.9–100.1) | 98.9 (97.8–101.6) | -0.3% |
| Lorenz | 100.4 (100.1–101.5) | 100.7 (100.2–101.6) | +0.3% |
| Duffing | 100.1 (97.9–101.3) | 100.4 (98.9–101.2) | +0.3% |
| Rose | 99.6 (98.2–100.8) | 98.8 (97.9–99.6) | -0.8% |
| Van der Pol | 99.7 (97.6–101.3) | 100.3 (98.9–101.6) | +0.6% |
| Ellipse with trail | 128.6 (126.5–132.5) | 130.6 (127.8–132.6) | +1.6% |

Marker-only medians moved by less than 1%. The trail median rose 1.6%, with overlapping ranges. Times are medians and ranges over seven 600-frame batches after two warmup batches, with alternating build order and a blocking pixel read every 60 frames. They include browser JavaScript, draw submission and synchronization. The measurement represents the whole batch on this graphics backend.

### Consumer bundles

Minified and gzip level-9 bytes for separate tree-shaken ES2022 ESM import scenarios with esbuild 0.28.2. The all-exports scenario retains every root runtime export. Each adapter row includes the selected motion and its shared runtime.

| Imports | Spatial min / gzip | DX min / gzip | Gzip change |
| --- | ---: | ---: | ---: |
| ellipse root | 1,639 / 811 | 1,524 / 762 | -49 |
| ellipse subpath | 1,639 / 811 | 1,524 / 762 | -49 |
| helix subpath | 1,438 / 729 | 1,438 / 731 | +2 |
| Lissajous subpath | 1,437 / 727 | 1,437 / 727 | 0 |
| Lorenz subpath | 1,322 / 753 | 1,322 / 752 | -1 |
| Rose subpath | 1,427 / 742 | 1,408 / 734 | -8 |
| Van der Pol subpath | 1,558 / 794 | 1,539 / 788 | -6 |
| ellipse + DOM | 10,075 / 4,104 | 10,265 / 4,188 | +84 |
| ellipse + Canvas marker | 10,089 / 4,135 | 10,289 / 4,218 | +83 |
| ellipse + SVG marker | 11,670 / 4,775 | 11,870 / 4,862 | +87 |
| helix + WebGL marker | 50,598 / 17,374 | 51,226 / 17,726 | +352 |
| ellipse + WebGL marker | 50,753 / 17,442 | 51,314 / 17,757 | +315 |
| Rose + WebGL marker | 50,589 / 17,407 | 51,198 / 17,750 | +343 |
| Van der Pol + WebGL marker | 50,721 / 17,433 | 51,330 / 17,773 | +340 |
| Duffing + WebGL marker | 50,439 / 17,341 | 51,069 / 17,694 | +353 |
| helix + WebGL paint | 41,731 / 14,937 | 42,369 / 15,285 | +348 |
| ellipse + generic animate | 5,874 / 2,492 | 5,739 / 2,439 | -53 |
| all root exports | 12,240 / 4,761 | 12,108 / 4,709 | -52 |
| ellipse + Canvas trail | 11,130 / 4,571 | 11,330 / 4,657 | +86 |
| ellipse + SVG trail | 12,740 / 5,231 | 12,940 / 5,320 | +89 |

### Reproduce the DX comparison

Use the preserved Spatial and DX distributions to reproduce these historical numbers. The exact baseline archive is `tmp/impact/spatial-consumer/oscillate-wildly-1.9.0.tgz`, SHA-256 `0e4c5334e1e9409131fae9b649014c927f49586530bca3dc4b668ed1c81ebe8b`. If you have the archive but no installed copy, extract it to a scratch directory and set `spatial` to its `package/dist` directory.

```sh
spatial=tmp/impact/spatial-consumer/node_modules/oscillate-wildly/dist
dx=tmp/impact/dx-consumer/node_modules/oscillate-wildly/dist
node scripts/measure-dx-impact.mjs "$spatial" "$dx" 7 > tmp/impact/dx-results.json
node scripts/measure-camera-impact.mjs "$spatial" "$dx" --dx > tmp/impact/dx-camera.json
```

The Node harness alternates build order over seven repetitions per workload, uses a fresh process for each repetition and warms up with 20% of the timed iteration count. It verifies sample and projection checksums, render counts and shared scheduler requests. Follow the Chromium setup in the development guide and check the reported graphics backend when comparing browser runs. [Build and validate](../docs/development.md#build-and-validate)

## Historical comparison through Spatial

Compared four builds on Apple M1 Max, macOS arm64, Node 26.15.1. **1.9.0** is commit `518d2d0`. **Flat API** contains the revised motion and playback API. **Ellipse** adds ellipse inclination and model-space Z. **Spatial** adds shared camera-relative depth and inclination for Rose and Van der Pol. All four builds used the checkout’s existing locked dependencies.

Relative to the Ellipse build, retained samples grew from **144 to 152 bytes for Rose** and **96 to 128 bytes for Van der Pol** at the default inclination. At 60° they used **168 and 144 bytes**, respectively. Median Rose throughput was level, and Van der Pol step-and-snapshot throughput rose **11.4%** with indexed reads of the integrator state. The tilted cases ran within 1% of their corresponding default medians. Gzipped Rose and Van der Pol subpath bundles grew by **118 and 127 bytes**. The Duffing + WebGL bundle grew by **179 bytes**, with the Duffing sampling implementation serving as a control for the shared renderer changes.

Ellipse inclination had raised the default ellipse’s retained sample from 120 to 128 bytes, with a 144-byte sample at 60°. The ellipse subpath grew by 120 bytes gzipped and the ellipse + WebGL bundle by 306 bytes in that step. Across the full API change from 1.9.0, complete samples retain 38–54% less heap space across the seven default motions. Rose and Lissajous throughput fell about 5%, while the numerical step-and-snapshot cases gained 6–21%.

### Retained memory

Each measurement retains 200,000 samples in a preallocated array and measures the change in V8 heap use after forced garbage collection. Values are median bytes per retained object, rounded to the nearest byte, with minimum–maximum ranges where they differ at that precision. The array itself is excluded.

| Motion | 1.9.0 full result | Flat API sample | Ellipse sample | Spatial sample | Change vs. 1.9.0 | 1.9.0 state alone |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Ellipse, flat | 280 | 120 | 128 | 128 | -54.3% | 144 |
| Ellipse, inclined 60° | — | — | 144 | 144 | — | — |
| Rose | 280 | 144 | 144 | 152 | -45.7% | 168 |
| Rose, inclined 60° | — | — | — | 168 | — | — |
| Lissajous | 328 | 192 | 192 | 192 | -41.5% | 192 |
| Helix | 312 | 152 | 152 | 152 | -51.3% | 144 |
| Van der Pol | 208 | 96 | 96 | 128 | -38.5% | 96 |
| Van der Pol, inclined 60° | — | — | — | 144 | — | — |
| Duffing | 256 | 120 | 120 | 120 | -53.1% | 120 |
| Lorenz | 256 | 120 | 120 | 120 | -53.1% | 120 |

The 1.9.0 result contained both a model state and a display pose. For callers that already saved only `.state`, the savings are smaller. A retained helix point costs about eight bytes more than its 1.9.0 state alone and includes the path segment. These figures measure retained sample objects. Peak allocation, process memory and renderer history buffers are outside this test.

### Sampling throughput

Millions of operations per CPU second, higher is faster. Results show the median and minimum–maximum range over seven fresh processes per build. Each worker warms up for 20% of its measured iteration count. The harness rotates and reverses the order of comparable builds. One Spatial run each for Helix and default Van der Pol measured well below its median. Both runs are included in the ranges.

| Motion | 1.9.0 | Flat API | Ellipse | Spatial | Median change vs. 1.9.0 | Median change vs. Ellipse |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Ellipse, flat | 24.09 (23.68–24.09) | 27.30 (26.86–27.33) | 27.31 (27.21–27.32) | 27.22 (27.11–27.25) | +13.0% | -0.3% |
| Ellipse, inclined 60° | — | — | 26.70 (26.34–26.76) | 26.96 (26.65–27.01) | — | +1.0% |
| Rose | 23.27 (23.23–23.29) | 22.13 (22.11–22.18) | 22.14 (22.10–22.18) | 22.13 (21.81–22.16) | -4.9% | 0.0% |
| Rose, inclined 60° | — | — | — | 21.98 (21.93–22.02) | — | — |
| Lissajous | 22.70 (22.63–22.75) | 21.63 (21.59–21.65) | 21.58 (21.24–21.63) | 21.59 (21.56–21.61) | -4.9% | +0.1% |
| Helix | 25.24 (25.01–25.25) | 25.45 (25.24–25.49) | 25.44 (25.13–25.50) | 25.37 (12.90–25.41) | +0.5% | -0.3% |
| Van der Pol | 8.49 (7.59–8.55) | 9.20 (9.14–9.22) | 9.18 (9.05–9.20) | 10.23 (6.93–10.29) | +20.5% | +11.4% |
| Van der Pol, inclined 60° | — | — | — | 10.24 (9.93–10.25) | — | — |
| Duffing | 5.38 (5.20–5.41) | 6.17 (6.06–6.19) | 6.16 (6.05–6.20) | 6.19 (5.97–6.20) | +15.0% | +0.5% |
| Lorenz | 7.56 (7.46–7.58) | 8.04 (7.92–8.08) | 8.06 (7.85–8.07) | 8.04 (8.00–8.07) | +6.4% | -0.3% |
| Lorenz, snapshot only | 91.07 (87.86–91.41) | 109.32 (108.84–113.67) | 109.67 (109.16–110.28) | 109.86 (109.32–110.34) | +20.6% | +0.2% |

Analytic cases use 3–4 million timed `sample(seconds)` calls at 1/120-second intervals. Numerical cases use 1.5 million fixed steps plus snapshots. The last row isolates 2.5 million snapshot reads. The harness verifies matching sums of model X and Y across comparable builds. After timing and heap measurement, the harness uses fresh motions to check zero depth at the default inclination, the 60° coordinates, and Van der Pol’s unrotated velocity. Comparisons against a default motion in the same build describe the inclined workload.

### Playback overhead

A default ellipse drove 600,000 simulated 60 Hz callbacks. Times are milliseconds for the whole run, lower is faster. The DOM case uses a fixed viewport stub and a custom callback reading model coordinates.

| Case | Build | Delivered frames including initial | CPU ms | Wall ms |
| --- | --- | ---: | ---: | ---: |
| DOM custom render | 1.9.0 | 600,000 | 148.84 (148.48–153.93) | 127.35 (126.92–131.81) |
| DOM custom render | Flat API | 600,000 | 154.27 (152.19–157.72) | 137.35 (135.99–141.44) |
| DOM custom render | Ellipse | 600,000 | 149.74 (148.31–157.12) | 132.34 (131.76–138.17) |
| DOM custom render | Spatial | 600,000 | 151.04 (150.34–152.51) | 133.73 (133.05–134.79) |
| `animate`, uncapped | Flat API | 600,000 | 91.95 (91.20–92.40) | 79.63 (79.07–79.97) |
| `animate`, uncapped | Ellipse | 600,000 | 93.38 (92.00–97.07) | 80.28 (78.94–83.97) |
| `animate`, uncapped | Spatial | 600,000 | 95.86 (95.00–97.17) | 82.37 (81.39–83.15) |
| `animate`, 30 fps | Flat API | 300,000 | 67.57 (67.05–68.36) | 54.76 (54.42–55.17) |
| `animate`, 30 fps | Ellipse | 300,000 | 68.64 (68.41–69.37) | 54.88 (54.58–55.37) |
| `animate`, 30 fps | Spatial | 300,000 | 70.62 (70.38–73.32) | 56.05 (55.94–58.52) |

Against the Ellipse build, median simulated DOM playback rose 0.9% in CPU time and 1.0% in wall time. The standalone `animate` path has no 1.9.0 equivalent. In the Spatial build, a 30 fps cap halved its delivered frame count and reduced CPU time by 26.3% relative to uncapped playback. The shared clock still receives every tick. Numerical integration continues at the same fixed step under a cap.

CPU time sums user and system time across the process and can exceed wall time. This test excludes browser layout, rasterization, compositing, WebGL drawing and application-specific rendering. It cannot predict a page’s frame rate or battery use.

### WebGL with an orbiting camera

Median wall time in microseconds per frame, with minimum–maximum ranges across seven runs. The comparison uses the Ellipse build immediately before these changes and the Spatial build. Rose and Van der Pol at 60° are new workloads.

| Motion | Ellipse build | Spatial build |
| --- | ---: | ---: |
| Ellipse | 98.6 (98.2–101.3) | 99.1 (98.5–100.2) |
| Helix | 99.9 (98.8–100.8) | 99.2 (95.9–100.3) |
| Lissajous | 99.1 (97.0–100.3) | 98.4 (96.4–100.0) |
| Lorenz | 100.1 (99.5–101.5) | 99.5 (98.5–100.4) |
| Duffing | 99.8 (98.9–100.7) | 99.8 (98.7–100.9) |
| Rose | — | 98.9 (97.4–100.5) |
| Van der Pol | — | 99.7 (98.4–100.8) |

Headless Chromium 153.0.8010.12 ran WebGL 1 through ANGLE on the Apple M1 Max Metal backend. The [camera benchmark](../scripts/measure-camera-impact.mjs) renders one lit marker at 1024 × 768 with an animated orthographic camera. It uses the same Duffing cylinder in both builds. Ellipse, Rose, and Van der Pol use 60° inclination. Each case warms up twice, then alternates build order across runs of 600 simulated 60 Hz ticks. A pixel read every 60 frames waits for GPU completion. Each run checks the callback count, WebGL error state and final marker pixel.

These batch averages include browser JavaScript, draw submission, GPU work and synchronization. They exclude initialization, display compositing and retained history. They cannot establish a displayed frame rate or isolate GPU time.

For the five matched cases, the medians moved by less than one microsecond per frame and all observed ranges overlapped. These results do not establish a speed change.

### Consumer bundle size

Bytes for tree-shaken ES2022 ESM exports built with esbuild 0.28.2, minified, then compressed with gzip level 9. Each row is a separate import scenario. The WebGL marker rows import the general WebGL adapter. The paint row imports the dedicated paint entry.

| Imports | 1.9.0 min / gzip | Flat API min / gzip | Ellipse min / gzip | Spatial min / gzip | Gzip change vs. 1.9.0 | Gzip change vs. Ellipse |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| ellipse root | 830 / 448 | 1,259 / 660 | 1,573 / 780 | 1,639 / 811 | +363 | +31 |
| ellipse subpath | 830 / 448 | 1,259 / 660 | 1,573 / 780 | 1,639 / 811 | +363 | +31 |
| helix subpath | 1,354 / 702 | 1,438 / 731 | 1,438 / 729 | 1,438 / 729 | +27 | 0 |
| Lissajous subpath | 947 / 495 | 1,437 / 727 | 1,437 / 727 | 1,437 / 727 | +232 | 0 |
| Lorenz subpath | 1,331 / 762 | 1,322 / 752 | 1,322 / 753 | 1,322 / 753 | -9 | 0 |
| Rose subpath | 644 / 389 | 1,126 / 625 | 1,126 / 624 | 1,427 / 742 | +353 | +118 |
| Van der Pol subpath | 1,176 / 634 | 1,221 / 667 | 1,221 / 667 | 1,558 / 794 | +160 | +127 |
| ellipse + DOM | 7,848 / 3,201 | 9,606 / 3,929 | 9,928 / 4,056 | 10,075 / 4,104 | +903 | +48 |
| ellipse + Canvas marker | 7,784 / 3,204 | 9,620 / 3,961 | 9,942 / 4,085 | 10,089 / 4,135 | +931 | +50 |
| ellipse + SVG marker | 9,443 / 3,879 | 11,201 / 4,597 | 11,522 / 4,727 | 11,670 / 4,775 | +896 | +48 |
| helix + WebGL marker | 47,810 / 16,275 | 49,715 / 16,995 | 50,050 / 17,197 | 50,598 / 17,374 | +1,099 | +177 |
| ellipse + WebGL marker | 47,290 / 15,989 | 49,538 / 16,933 | 50,137 / 17,239 | 50,753 / 17,442 | +1,453 | +203 |
| Rose + WebGL marker | 47,104 / 15,954 | 49,405 / 16,921 | 49,736 / 17,118 | 50,589 / 17,407 | +1,453 | +289 |
| Van der Pol + WebGL marker | 47,636 / 16,145 | 49,501 / 16,938 | 49,832 / 17,123 | 50,721 / 17,433 | +1,288 | +310 |
| Duffing + WebGL marker | 47,740 / 16,216 | 49,560 / 16,973 | 49,891 / 17,162 | 50,439 / 17,341 | +1,125 | +179 |
| helix + WebGL paint | 38,953 / 13,865 | 40,849 / 14,577 | 41,184 / 14,751 | 41,731 / 14,937 | +1,072 | +186 |
| ellipse + generic animate | — | 5,488 / 2,345 | 5,805 / 2,463 | 5,874 / 2,492 | — | +29 |

Importing just the ellipse through the root produced the same size as its individual subpath. The adapter totals include their selected motion, the shared playback runtime and the mapping from model samples to display coordinates.

### Reproduction

Run from the repository root with its locked dependencies installed. These commands reproduce the historical Spatial comparison and create an isolated 1.9.0 build from the recorded commit. The benchmark uses the esbuild installation resolved through the existing `tsx` development dependency.

```sh
mkdir -p tmp/impact/spatial-measures
baseline=$(mktemp -d "$PWD/tmp/impact/base.XXXXXX")
git archive 518d2d0 | tar -x -C "$baseline"
ln -s "$PWD/node_modules" "$baseline/node_modules"
(cd "$baseline" && pnpm build)
spatial=tmp/impact/spatial-consumer/node_modules/oscillate-wildly/dist
node scripts/measure-impact.mjs "$baseline/dist" "$spatial" 7 tmp/impact/pre-ellipse/dist \
  tmp/impact/pre-spatial/dist \
  > tmp/impact/spatial-measures/results.json
```

The optional fourth and fifth arguments point to the saved Flat API and Ellipse builds. Both use the same build configuration. Omit both to compare Spatial directly with 1.9.0. The intermediate builds came from uncommitted source snapshots and are available in the original measurement workspace. The Spatial package archive is at `tmp/impact/spatial-consumer/oscillate-wildly-1.9.0.tgz`.

To repeat the camera comparison with the saved Ellipse build and installed Playwright Chromium, run the following command and check the reported graphics backend before comparing measurements.

```sh
node scripts/measure-camera-impact.mjs tmp/impact/pre-spatial/dist "$spatial" \
  > tmp/impact/spatial-measures/camera-final.json
```

For each motion and build, multiply each batch's `ms` by 1,000 and divide by `frames` to obtain microseconds per frame. The table shows the median and range of those averages.

The [benchmark](../scripts/measure-impact.mjs) emits per-run JSON. Divide iterations by CPU milliseconds and then by 1,000 for millions of operations per CPU second. Compute medians before rounding. Machine load, JIT compilation and garbage collection can affect repeated results.
