// node scripts/measure-paint-impact.mjs <before-dist> <after-dist>
import { strict as assert } from 'node:assert';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const paths = process.argv.slice(2);
assert.equal(paths.length, 2, 'Pass two dist directories');
const builds = await Promise.all(paths.map((path) => import(pathToFileURL(resolve(path, 'webgl/ribbon.js')).href)));
const fullBudget = 12_000;

const bytes = (array) => Buffer.from(array.buffer, array.byteOffset, array.byteLength);
const storageBytes = ({ footprints, vertices, colors }) => footprints.vertices.byteLength
  + footprints.normals.byteLength + (vertices?.byteLength ?? 0) + (colors?.byteLength ?? 0);

const result = {};
for (const name of ['createRibbonBrush', 'createTrimmingPaintBrush']) {
  for (const limit of [1, 2, 23, fullBudget]) {
    // Both constructors retain their default spatial orientation. Small budgets
    // exercise stroke breaks and rolling wraparound; the full one is continuous.
    const brushes = builds.map((build) => build[name](limit));
    const samples = limit === fullBudget ? fullBudget : 65;
    for (let i = 0; i < samples; i++) {
      const pose = { x: Math.sin(i / 23), y: Math.cos(i / 25), z: i / 311 };
      const width = 0.07 + Math.sin(i / 2) * 0.01;
      const side = { x: Math.cos(i / 23), y: Math.sin(i / 25), z: 0.1 };
      const color = [0.4, (i % 31) / 31, 0.3];
      const footprint = {
        axisX: { x: 1, y: 0, z: 0 },
        axisY: { x: 0, y: 1, z: 0 },
        shape: i % 2 ? 'circle' : 'square',
      };
      for (const brush of brushes) {
        if (limit !== fullBudget && i % 8 === 0) brush.breakStroke();
        brush.add(pose, i / 120, width, side, color, footprint);
      }
      if (limit !== fullBudget || i === samples - 1) {
        const [before, after] = brushes.map((brush) => brush.footprints);
        const label = `${name}, budget ${limit}, deposit ${i + 1}`;
        assert.equal(before.count, after.count, `${label}: footprint counts differ`);
        assert.equal(before.start ?? 0, after.start ?? 0, `${label}: oldest slots differ`);
        assert.equal(Buffer.compare(bytes(before.vertices), bytes(after.vertices)), 0, `${label}: vertices differ`);
        assert.equal(Buffer.compare(bytes(before.normals), bytes(after.normals)), 0, `${label}: normals differ`);
      }
    }
    if (limit === fullBudget) {
      const [beforeBytes, afterBytes] = brushes.map(storageBytes);
      result[name] = { beforeBytes, afterBytes };
    }
  }
}
console.log(JSON.stringify(result, null, 2));
