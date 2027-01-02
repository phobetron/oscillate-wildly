// node scripts/measure-camera-impact.mjs [previous-dist] [current-dist] [--dx]
// Compare lit markers in a moving camera. All modules come from local builds.
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const roots = {
  previous: resolve(process.argv[2] ?? 'tmp/impact/pre-spatial/dist'),
  current: resolve(process.argv[3] ?? 'dist'),
};
const dxComparison = process.argv[4] === '--dx';
const browser = await chromium.launch({
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chromium' }),
  args: process.platform === 'darwin' ? ['--enable-gpu', '--use-angle=metal'] : ['--enable-gpu'],
});
try {
  const page = await browser.newPage();
  await page.route('**/*', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/') return route.fulfill({
      contentType: 'text/html',
      headers: { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' },
      body: '<!doctype html><canvas width="1024" height="768"></canvas>',
    });
    const module = /^\/(previous|current)\/([\w-]+(?:\/[\w-]+)*\.js)$/.exec(path);
    if (!module) return route.abort();
    return route.fulfill({ contentType: 'text/javascript', body: await readFile(resolve(roots[module[1]], module[2])) });
  });
  await page.goto('http://localhost/');
  const result = await page.evaluate(async (dxComparison) => {
    const api = {};
    for (const build of ['previous', 'current']) {
      api[build] = { ...await import('/' + build + '/index.js'), ...await import('/' + build + '/webgl/index.js') };
    }
    const canvas = document.querySelector('canvas');
    const gl = canvas.getContext('webgl', { alpha: true, depth: true, antialias: false });
    if (!gl) throw Error('WebGL unavailable');
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const device = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unreported';
    const pixel = new Uint8Array(4);
    const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    const runs = [];
    const scenarios = [
      ['Ellipse', 1.25, 0], ['Helix', 2, 1], ['Lissajous', 1.8, 0], ['Lorenz', 42.5, 27.5],
      ['Duffing', 2.1, 0], ['Rose', 1.25, 0], ['VanderPol', 3.75, 0],
    ];
    if (dxComparison) scenarios.push(['Ellipse', 1.25, 0, true]);
    for (let round = -2; round < 7; round++) {
      for (const [name, extent, z, trail] of scenarios) {
        const newTilt = name === 'VanderPol' || name === 'Rose';
        const builds = newTilt && !dxComparison
          ? ['current']
          : round % 2 ? ['current', 'previous'] : ['previous', 'current'];
        for (const build of builds) {
          const lib = api[build];
          const motion = lib['create' + name + 'Motion'](newTilt || name === 'Ellipse' ? { inclination: Math.PI / 3 } : {});
          let tick, count = 0, last;
          window.requestAnimationFrame = callback => { tick = callback; return 1; };
          window.cancelAnimationFrame = () => { tick = undefined; };
          const controller = lib.animateWebGL(canvas, motion, {
            offscreen: false,
            lighting: true,
            framing: { fit: 'contain' },
            trail: trail ? { maxSamples: 128, width: 3 } : undefined,
            camera({ elapsedSeconds }) {
              const angle = elapsedSeconds * Math.PI / 5;
              return {
                position: { x: 5 * extent * Math.sin(angle), y: extent, z: z + 5 * extent * Math.cos(angle) },
                target: { x: 0, y: 0, z }, near: 0.1, far: 10 * extent,
                bounds: { minX: -extent, maxX: extent, minY: -extent, maxY: extent },
              };
            },
            position: name !== 'Duffing' ? undefined : ({ sample: { x, y, forcingPhaseRadians: angle } }) => {
              const r = 1.2 + 0.8 * Math.tanh(x / 3);
              return { x: r * Math.cos(angle), y: y / 3, z: r * Math.sin(angle) };
            },
            marker({ screen }) { count++; last = screen; return { radius: 8 }; },
          });
          tick(0);
          sync();
          const start = performance.now();
          for (let i = 1; i <= 600; i++) {
            tick(i * 1000 / 60);
            if (i % 60 === 0) sync();
          }
          const ms = performance.now() - start;
          gl.readPixels(Math.floor(last.x), canvas.height - 1 - Math.floor(last.y), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
          if (!pixel[3] || count !== 601 || gl.getError()) throw Error('Invalid marker run for ' + name);
          controller.dispose();
          if (round >= 0) runs.push({ name: trail ? `${name} with trail` : name, build, round, ms });
        }
      }
    }
    return { device, frames: 600, runs };
  }, dxComparison);
  console.log(JSON.stringify({ chromium: browser.version(), ...result }, null, 2));
} finally {
  await browser.close();
}
