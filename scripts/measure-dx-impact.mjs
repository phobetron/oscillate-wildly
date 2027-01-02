// node scripts/measure-dx-impact.mjs <before-dist> <after-dist> [repetitions] [--dx] [--playback <case> ...]
import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { arch, cpus, platform, release } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { measureBundles, motionCases } from './measure-impact.mjs';

const ticks = 240_000;
const warmupTicks = ticks / 5;
const framesToKeep = 100_000;
const planarCases = [
  'animate', 'animate 30 fps', 'animate ×8',
  'DOM custom render', 'DOM default marker', 'Canvas custom marker', 'Canvas cached path',
  'DOM project 16 samples', 'DOM custom mapping and project 16 samples',
  'DOM project 16 samples with scale clamps',
];
const extraBundles = [
  ['all root exports', ['.:*']],
  ['ellipse + Canvas path', ['.:createEllipseMotion', './canvas:animateCanvas', './canvas/path:createCanvasPath']],
  ['ellipse + Canvas trail', ['.:createEllipseMotion', './canvas:animateCanvas', './canvas/trail:createCanvasTrail']],
  ['ellipse + SVG trail', ['.:createEllipseMotion', './svg:animateSvg', './svg/trail:createSvgTrail']],
];

const importFrom = (dist, module) => import(pathToFileURL(join(dist, module)).href);

function heapUsed() {
  for (let i = 0; i < 3; i += 1) globalThis.gc();
  return process.memoryUsage().heapUsed;
}

function relativeMatch(a, b) {
  return Math.abs(a - b) <= 1e-10 * Math.max(Math.abs(a), Math.abs(b), 1);
}

async function measurePlayback(dist, build, name) {
  const { animate, createEllipseMotion } = await importFrom(dist, 'index.js');
  const { animateDom } = await importFrom(dist, 'dom/index.js');
  const { animateCanvas, renderCanvasMarker } = await importFrom(dist, 'canvas/index.js');
  const { createCanvasPath } = await importFrom(dist, 'canvas/path.js');
  const old = build === 'spatial';
  const customMap = name.includes('custom mapping');
  const clampScale = name.includes('scale clamps');
  const clamp = (scale) => Math.max(0.7, Math.min(1.3, 1 + 1.5 * (scale - 1)));
  const markerScale = clampScale
    ? old ? { depthStrength: 1.5, minMarkerScale: 0.7, maxMarkerScale: 1.3 }
      : { strength: 1.5, min: 0.7, max: 1.3 }
    : undefined;
  const mapSample = ({ x, y, z }) => ({ x: x * 0.8, y: y * 0.9, scale: 1 + z * 0.1 });
  const width = 800;
  const height = 600;
  let markerTransform = '';
  let markerWrites = 0;
  const targets = {
    viewport: { getBoundingClientRect: () => ({ width, height }) },
    marker: { style: {
      get transform() { return markerTransform; },
      set transform(value) { markerTransform = value; markerWrites++; },
      opacity: '',
    } },
  };
  let arcX = 0;
  let arcY = 0;
  let arcRadius = 0;
  let pathLines = 0;
  let pathChecksum = 0;
  const canvas = {
    getBoundingClientRect: targets.viewport.getBoundingClientRect,
    getContext: () => context,
    width: 1600,
    height: 1200,
  };
  const context = {
    save() {}, restore() {}, setTransform() {}, clearRect() {}, scale() {}, beginPath() {}, fill() {},
    arc(x, y, radius) { arcX = x; arcY = y; arcRadius = radius; },
    moveTo() {}, stroke() {},
    lineTo(x, y) { pathLines++; pathChecksum += x + 2 * y; },
  };

  function run(iterations, { timing = false, retain = false } = {}) {
    markerWrites = 0;
    let pending;
    let requests = 0;
    globalThis.requestAnimationFrame = (callback) => {
      assert.equal(pending, undefined);
      requests++;
      pending = callback;
      return requests;
    };
    globalThis.cancelAnimationFrame = () => { pending = undefined; };
    let checksum = 0;
    let liveChecksum = 0;
    let liveSample;
    let liveScreen;
    let renders = 0;
    const kept = retain ? new Array(iterations).fill(null) : undefined;
    const motion = createEllipseMotion({ inclination: Math.PI / 3 });
    const drawPath = name === 'Canvas cached path' ? createCanvasPath(motion, { maxSegments: 128 }) : undefined;
    pathLines = pathChecksum = 0;
    const projectorInputs = Array.from({ length: 16 }, (_, index) => motion.at(index / 16));
    // The pre-DX controller accepted presentation coordinates. The caller
    // supplies the equivalent ellipse mapping before projecting a model sample.
    const manualProjection = customMap
      ? (sample) => {
        const { x, y, scale } = mapSample(sample);
        return { x, y, depth: scale };
      }
      : ({ x, y, z }) => {
        const depth = 1 + 0.5 * Math.max(-1, Math.min(1, z));
        return { x, y, depth: clampScale ? clamp(depth) : depth };
      };
    const project = name.includes('project')
      ? old ? (frame, sample) => frame.project(manualProjection(sample))
        : (frame, sample) => frame.projectSample(sample)
      : undefined;
    function consume(frame) {
      if (kept) kept[renders] = frame;
      renders++;
      const { x, y } = frame.sample;
      checksum += x + y;
      if (project) {
        for (let i = 0; i < projectorInputs.length; i++) {
          const pixel = project(frame, projectorInputs[i]);
          checksum += (i + 1) * (pixel.x + 2 * pixel.y + 100 * (old ? pixel.depth : pixel.scale));
        }
      }
    }
    function consumeCustomMapping(frame) {
      // Spatial has no live mapper, so the callback projects the live sample
      // manually. DX has already mapped it to frame.screen.
      liveSample = frame.sample;
      liveScreen = old ? project(frame, liveSample) : frame.screen;
      liveChecksum += liveScreen.x + 2 * liveScreen.y + 100 * (old ? liveScreen.depth : liveScreen.scale);
      consume(frame);
    }
    const standalone = name.startsWith('animate');
    const count = name.endsWith('×8') ? 8 : 1;
    const fps = name.includes('30 fps') ? 30 : undefined;
    const framing = { fit: 'contain', bounds: { minX: -1, maxX: 1, minY: -1, maxY: 1 } };
    const controllers = standalone
      ? Array.from({ length: count }, () => animate(motion, (sample) => {
        checksum += sample.x + sample.y;
        renders++;
      }, { fps }))
      : name.startsWith('Canvas')
        ? [animateCanvas(canvas, motion, {
          framing,
          render: old
            ? (ctx, frame) => { drawPath?.(ctx, frame); renderCanvasMarker(ctx, frame); consume(frame); }
            : (frame, ctx) => { drawPath?.(frame, ctx); renderCanvasMarker(frame, ctx); consume(frame); },
        })]
        : [animateDom(targets, motion, {
          framing,
          markerScale,
          render: name === 'DOM default marker' ? undefined : customMap ? consumeCustomMapping : consume,
          ...(!old && customMap ? { mapSample } : {}),
        })];
    const heapBefore = retain ? heapUsed() : undefined;
    const cpuStart = timing ? process.cpuUsage() : undefined;
    const wallStart = timing ? performance.now() : undefined;
    for (let i = 0; i < iterations; i += 1) {
      const callback = pending;
      pending = undefined;
      callback(i * 1000 / 60);
    }
    const wallMs = timing ? performance.now() - wallStart : undefined;
    const cpu = timing ? process.cpuUsage(cpuStart) : undefined;
    const bytesPerFrame = retain ? (heapUsed() - heapBefore) / (iterations - 1) : undefined;
    if (customMap) {
      const pose = mapSample(liveSample);
      const padding = 16; // Default contain padding in both builds.
      const pixelsPerUnit = (height - 2 * padding) / 2;
      assert.deepEqual([liveScreen.x, liveScreen.y, old ? liveScreen.depth : liveScreen.scale],
        [width / 2 + pose.x * pixelsPerUnit, height / 2 + pose.y * pixelsPerUnit, pose.scale]);
      assert(Number.isFinite(liveChecksum));
    }
    if (name === 'DOM default marker') {
      const { transform } = targets.marker.style;
      renders = markerWrites;
      assert.match(transform, /^translate\(.+px, .+px\) translate\(-50%, -50%\) scale\(.+\)$/);
      for (const number of transform.match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi)) checksum += Number(number);
    }
    for (const controller of controllers) controller.dispose();
    assert.equal(pending, undefined);
    assert.equal(requests, iterations + 1);
    if (name === 'DOM default marker') {
      // The DOM adapter restores the inline transform on cleanup.
      assert.equal(targets.marker.style.transform, '');
    }
    assert.equal(renders, count * iterations / (fps ? 2 : 1));
    assert(Number.isFinite(checksum));
    if (name.startsWith('Canvas')) {
      assert(arcX > 0 && arcY > 0 && arcRadius > 0);
      checksum += arcX + arcY + arcRadius;
      if (drawPath) {
        assert.equal(pathLines, 128 * renders);
        assert(Number.isFinite(pathChecksum));
        checksum += pathChecksum;
      }
    }
    if (kept) {
      for (const { screen } of kept) checksum += screen.x;
      assert(Number.isFinite(checksum));
    }
    return {
      checksum, renders, requests,
      ...(customMap ? { liveChecksum } : {}),
      wallMs, cpuMs: cpu ? (cpu.user + cpu.system) / 1000 : undefined,
      bytesPerFrame,
    };
  }

  run(warmupTicks);
  const result = run(ticks, { timing: true });
  if (name === 'DOM custom render') {
    result.bytesPerFrame = run(framesToKeep, { retain: true }).bytesPerFrame;
  }
  return result;
}

const args = process.argv.slice(2);
const [first, second, third, fourth] = args;
if (first === '--worker') {
  console.log(JSON.stringify(await measurePlayback(second, third, fourth)));
} else {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: { dx: { type: 'boolean' }, playback: { type: 'string', multiple: true } },
  });
  const [beforeDist, afterDist, repeat] = positionals;
  assert(beforeDist && afterDist && positionals.length <= 3, 'Pass two dist directories and an optional repetition count');
  const builds = values.dx
    ? { before: resolve(beforeDist), after: resolve(afterDist) }
    : { spatial: resolve(beforeDist), dx: resolve(afterDist) };
  const [before, after] = Object.keys(builds);
  const repetitions = Number(repeat ?? 7);
  assert(Number.isInteger(repetitions) && repetitions > 0);
  const playbackCases = [...new Set(values.playback ?? planarCases)];
  for (const name of playbackCases) assert(planarCases.includes(name), `Unknown playback workload: ${name}`);
  const results = {
    environment: {
      node: process.version, os: `${platform()} ${release()}`, arch: arch(), cpu: cpus()[0]?.model,
      repetitions, ticks, framesToKeep,
    },
  };
  for (const [build, dist] of Object.entries(builds)) {
    const bundles = await measureBundles(dist, false);
    Object.assign(bundles.sizes, (await measureBundles(dist, false, extraBundles)).sizes);
    results[build] = { bundles, motions: {}, playback: {} };
  }
  const motionScript = fileURLToPath(new URL('./measure-impact.mjs', import.meta.url));
  const playbackScript = fileURLToPath(import.meta.url);
  for (const [group, script, workloads] of [
    ['motions', motionScript, values.playback ? [] : motionCases],
    ['playback', playbackScript, playbackCases.map((name) => ({ name, iterations: ticks }))],
  ]) {
    for (const workload of workloads) {
      for (let run = 0; run < repetitions; run++) {
        const order = run % 2 ? [after, before] : [before, after];
        for (const build of order) {
          const side = group === 'motions' ? 'after' : values.dx ? 'dx' : build;
          const output = execFileSync(process.execPath, [
            '--expose-gc', script, '--worker', builds[build], side, workload.name,
          ], { encoding: 'utf8' });
          (results[build][group][workload.name] ??= []).push({
            iterations: workload.iterations, ...JSON.parse(output),
          });
        }
        const baseline = results[before][group][workload.name][run];
        const current = results[after][group][workload.name][run];
        const baselineChecksum = baseline.value ?? baseline.checksum;
        const currentChecksum = current.value ?? current.checksum;
        assert(relativeMatch(baselineChecksum, currentChecksum),
          `${workload.name} checksum differs: ${baselineChecksum} vs ${currentChecksum}`);
        if (baseline.liveChecksum !== undefined) {
          assert(relativeMatch(baseline.liveChecksum, current.liveChecksum),
            `${workload.name} live checksum differs: ${baseline.liveChecksum} vs ${current.liveChecksum}`);
        }
        assert.equal(baseline.renders, current.renders);
      }
    }
  }
  console.log(JSON.stringify(results, null, 2));
}
