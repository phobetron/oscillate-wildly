// Run from the repository root with its locked development dependencies installed.
// node scripts/measure-impact.mjs [baseline-dist] [current-dist] [repetitions] [flat-dist] [ellipse-dist]
// The optional flat build has standalone animate and predates ellipse inclination.
// The optional ellipse build predates shared camera-relative depth and Rose/Van der Pol inclination.
// All dist directories must be Rslib ESM builds from the source being compared.
import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { arch, cpus, platform, release } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

const samplesToKeep = 200_000;
const step = 1 / 120;
const inclinationRadians = Math.PI / 3;
export const motionCases = [
  { name: 'ellipse', factory: 'createEllipseMotion', iterations: 4_000_000 },
  { name: 'ellipse inclined', factory: 'createEllipseMotion', iterations: 4_000_000, inclinedSince: 'ellipse' },
  { name: 'rose', factory: 'createRoseMotion', iterations: 3_000_000 },
  { name: 'rose inclined', factory: 'createRoseMotion', iterations: 3_000_000, inclinedSince: 'after' },
  { name: 'lissajous', factory: 'createLissajousMotion', iterations: 3_000_000 },
  { name: 'helix', factory: 'createHelixMotion', iterations: 4_000_000 },
  { name: 'van der pol', factory: 'createVanderPolMotion', iterations: 1_500_000, advance: true },
  { name: 'van der pol inclined', factory: 'createVanderPolMotion', iterations: 1_500_000, advance: true, inclinedSince: 'after' },
  { name: 'duffing', factory: 'createDuffingMotion', iterations: 1_500_000, advance: true },
  { name: 'lorenz snapshot', factory: 'createLorenzMotion', iterations: 2_500_000 },
  { name: 'lorenz step and snapshot', factory: 'createLorenzMotion', iterations: 1_500_000, advance: true },
];
const animationCases = [
  { name: 'DOM custom render', iterations: 600_000 },
  { name: 'generic animate', iterations: 600_000, generic: true },
  { name: 'generic animate at 30 FPS', iterations: 600_000, generic: true, fps: 30 },
];
const bundles = [
  ['ellipse root', ['.:createEllipseMotion']],
  ['ellipse subpath', ['./motions/ellipse:createEllipseMotion']],
  ['helix subpath', ['./motions/helix:createHelixMotion']],
  ['Lissajous subpath', ['./motions/lissajous:createLissajousMotion']],
  ['Lorenz subpath', ['./motions/lorenz:createLorenzMotion']],
  ['Rose subpath', ['./motions/rose:createRoseMotion']],
  ['Van der Pol subpath', ['./motions/vander-pol:createVanderPolMotion']],
  ['ellipse + DOM', ['.:createEllipseMotion', './dom:animateDom']],
  ['ellipse + Canvas marker', ['.:createEllipseMotion', './canvas:animateCanvas']],
  ['ellipse + SVG marker', ['.:createEllipseMotion', './svg:animateSvg']],
  ['helix + WebGL marker', ['.:createHelixMotion', './webgl:animateWebGL']],
  ['ellipse + WebGL marker', ['.:createEllipseMotion', './webgl:animateWebGL']],
  ['Rose + WebGL marker', ['.:createRoseMotion', './webgl:animateWebGL']],
  ['Van der Pol + WebGL marker', ['.:createVanderPolMotion', './webgl:animateWebGL']],
  ['Duffing + WebGL marker', ['.:createDuffingMotion', './webgl:animateWebGL']],
  ['helix + WebGL paint', ['.:createHelixMotion', './webgl/paint:animateWebGLPaint']],
  ['ellipse + generic animate', ['.:createEllipseMotion', '.:animate'], true],
];

function importFrom(dist, name) {
  return import(pathToFileURL(join(dist, name)).href);
}

function timed(work) {
  const cpu = process.cpuUsage();
  const start = performance.now();
  const value = work();
  const wallMs = performance.now() - start;
  const { user, system } = process.cpuUsage(cpu);
  return { value, wallMs, cpuMs: (user + system) / 1000 };
}

function heapUsed() {
  for (let i = 0; i < 3; i += 1) globalThis.gc();
  return process.memoryUsage().heapUsed;
}

function retainedBytes(read, select) {
  // Allocate the backing array before the baseline GC to measure its referents only.
  const kept = new Array(samplesToKeep).fill(null);
  const initial = heapUsed();
  for (let i = 0; i < samplesToKeep; i += 1) kept[i] = select(read(i));
  const retained = heapUsed() - initial;
  // Read every entry after GC so the returned samples cannot become unreachable early.
  let sum = 0;
  for (const sample of kept) sum += (sample.state ?? sample).x;
  assert(Number.isFinite(sum));
  return retained / samplesToKeep;
}

function verifyInclination(factory, workload) {
  const read = (model) => {
    if (model.kind === 'analytic') return model.sample(model.periodSeconds / 16);
    for (let i = 0; i < 10; i += 1) model.step(step);
    return model.snapshot();
  };
  const source = read(factory());
  assert.equal(source.z, 0, 'default sample must have zero depth');
  if (workload.advance) assert.equal(source.velocity, source.y);
  if (workload.inclinedSince) {
    assert(Math.abs(source.y) > 1e-12, 'inclination check needs a nonzero Y coordinate');
    const sample = read(factory({ inclination: inclinationRadians }));
    assert.equal(sample.x, source.x);
    assert(Math.abs(sample.y - source.y * Math.cos(inclinationRadians)) < 1e-12);
    assert(Math.abs(sample.z - source.y * Math.sin(inclinationRadians)) < 1e-12);
    if (workload.advance) assert.equal(sample.velocity, source.velocity);
  }
}

function measureMotion(root, workload, side) {
  const isBefore = side === 'before';
  const factory = root[workload.factory];
  const motion = factory(workload.inclinedSince ? { inclination: inclinationRadians } : undefined);
  const read = motion.kind === 'analytic'
    ? (index) => motion.sample(index * step)
    : workload.advance
      ? () => { motion.step(step); return motion.snapshot(); }
      : () => motion.snapshot();
  const stateOf = isBefore ? (sample) => sample.state : (sample) => sample;
  function run(iterations) {
    let sum = 0;
    for (let i = 0; i < iterations; i += 1) {
      const sample = stateOf(read(i));
      sum += sample.x + sample.y;
    }
    return sum;
  }
  run(workload.iterations / 5);
  motion.reset?.();
  const result = timed(() => run(workload.iterations));
  motion.reset?.();
  const bytesPerSample = retainedBytes(read, (sample) => sample);
  motion.reset?.();
  const bytesPerState = retainedBytes(read, stateOf);
  assert(Number.isFinite(result.value));
  // Use fresh motions after measurement so verification cannot affect JIT warmup.
  if (workload.factory === 'createEllipseMotion' && !isBefore) {
    const ellipse = factory(workload.inclinedSince ? { inclination: inclinationRadians } : undefined);
    const start = ellipse.sample(0);
    if (side === 'flat') {
      assert.equal(start.z, undefined, 'flat comparison build already provides ellipse depth');
    } else if (workload.inclinedSince) {
      const quarter = ellipse.sample(ellipse.periodSeconds / 4);
      const half = ellipse.sample(ellipse.periodSeconds / 2);
      assert(Math.abs(start.y - Math.cos(inclinationRadians)) < 1e-12);
      assert(Math.abs(start.z - Math.sin(inclinationRadians)) < 1e-12);
      assert(Math.abs(quarter.x + 1) < 1e-12 && Math.abs(quarter.z) < 1e-12);
      assert(Math.abs(half.z + Math.sin(inclinationRadians)) < 1e-12);
    } else {
      assert.equal(start.z, 0, 'default ellipse must have zero depth');
    }
  }
  if (side === 'after' && (workload.factory === 'createRoseMotion' || workload.factory === 'createVanderPolMotion')) {
    verifyInclination(factory, workload);
  }
  return { ...result, bytesPerSample, bytesPerState };
}

function measureAnimation(root, dom, workload, isBefore) {
  function run(iterations, measure) {
    let pending;
    globalThis.requestAnimationFrame = (callback) => { pending = callback; return 1; };
    globalThis.cancelAnimationFrame = () => { pending = undefined; };
    let checksum = 0;
    let renders = 0;
    function receive(sample) {
      checksum += sample.x + sample.y;
      renders += 1;
    }
    const motion = root.createEllipseMotion();
    const renderFrame = isBefore ? (frame) => receive(frame.state) : (frame) => receive(frame.sample);
    const viewport = { getBoundingClientRect: () => ({ width: 800, height: 600 }) };
    const marker = { style: { transform: '', opacity: '' } };
    const controller = workload.generic
      ? root.animate(motion, receive, { fps: workload.fps })
      : dom.animateDom({ viewport, marker }, motion, { render: renderFrame });
    function play() {
      for (let i = 0; i < iterations; i += 1) {
        const callback = pending;
        pending = undefined;
        callback(i * 1000 / 60);
      }
      return checksum;
    }
    const result = measure ? timed(play) : play();
    controller.dispose();
    assert.equal(pending, undefined);
    assert.equal(renders, workload.fps ? iterations / 2 : iterations);
    return { ...result, renders };
  }
  run(workload.iterations / 5, false);
  return run(workload.iterations, true);
}

async function measureWorker(dist, side, name) {
  const root = await importFrom(dist, 'index.js');
  const workload = motionCases.find((item) => item.name === name);
  const result = workload
    ? measureMotion(root, workload, side)
    : measureAnimation(root, await importFrom(dist, 'dom/index.js'), animationCases.find((item) => item.name === name), side === 'before');
  console.log(JSON.stringify(result));
}

export async function measureBundles(dist, isBefore, scenarios = bundles) {
  const require = createRequire(join(process.cwd(), 'package.json'));
  const esbuild = createRequire(require.resolve('tsx'))('esbuild');
  const manifest = JSON.parse(await readFile(join(process.cwd(), 'package.json'), 'utf8'));
  const sizes = {};
  for (const [label, entries, generic] of scenarios) {
    if (isBefore && generic) continue;
    const imports = entries.map((entry, index) => {
      const [subpath, symbol] = entry.split(':');
      const module = resolve(dist, manifest.exports[subpath].import.replace(/^\.\/dist\//, ''));
      return symbol === '*'
        ? `import * as entry${index} from ${JSON.stringify(module)};`
        : `import { ${symbol} as entry${index} } from ${JSON.stringify(module)};`;
    });
    const names = entries.map((_, index) => `entry${index}`);
    const build = await esbuild.build({
      stdin: { contents: `${imports.join('\n')}\nexport { ${names.join(', ')} };`, resolveDir: dist },
      bundle: true,
      treeShaking: true,
      minify: true,
      write: false,
      format: 'esm',
      target: 'es2022',
    });
    const output = build.outputFiles[0].contents;
    sizes[label] = { minified: output.length, gzip: gzipSync(output, { level: 9 }).length };
  }
  return { esbuild: esbuild.version, sizes };
}

async function main() {
  const [beforeArgument, afterArgument, repetitionsArgument, flatArgument, ellipseArgument] = process.argv.slice(2);
  if (beforeArgument === '--worker') {
    await measureWorker(afterArgument, repetitionsArgument, process.argv[5]);
  } else {
    const builds = {
      before: resolve(beforeArgument ?? 'tmp/impact/before/dist'),
      ...(flatArgument ? { flat: resolve(flatArgument) } : {}),
      ...(ellipseArgument ? { ellipse: resolve(ellipseArgument) } : {}),
      after: resolve(afterArgument ?? 'dist'),
    };
    const repetitions = Number(repetitionsArgument ?? 7);
    assert(Number.isInteger(repetitions) && repetitions > 0);
    const results = {
      environment: {
        node: process.version, os: `${platform()} ${release()}`, arch: arch(), cpu: cpus()[0]?.model,
        repetitions, samplesToKeep, inclinationRadians,
      },
    };
    for (const [side, dist] of Object.entries(builds)) {
      results[side] = { bundles: await measureBundles(dist, side === 'before'), runtime: {} };
    }
    const script = fileURLToPath(import.meta.url);
    for (const workload of [...motionCases, ...animationCases]) {
      const sides = Object.keys(builds).filter((side) =>
        (!workload.inclinedSince || side === workload.inclinedSince || side === 'after') &&
        (!workload.generic || side !== 'before'));
      for (let run = 0; run < repetitions; run += 1) {
        const offset = Math.floor(run / 2) % sides.length;
        const order = [...sides.slice(offset), ...sides.slice(0, offset)];
        if (run % 2 !== 0) order.reverse();
        for (const side of order) {
          const raw = execFileSync(process.execPath, ['--expose-gc', script, '--worker', builds[side], side, workload.name], { encoding: 'utf8' });
          const result = { iterations: workload.iterations, ...JSON.parse(raw) };
          (results[side].runtime[workload.name] ??= []).push(result);
        }
        const baseline = results[sides[0]].runtime[workload.name][run].value;
        for (const side of sides.slice(1)) {
          const value = results[side].runtime[workload.name][run].value;
          assert(Math.abs(value - baseline) < 1e-6, `${workload.name} checksum differs for ${side}: ${baseline} vs ${value}`);
        }
      }
    }
    console.log(JSON.stringify(results, null, 2));
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
