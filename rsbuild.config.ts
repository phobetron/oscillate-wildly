import { defineConfig } from '@rsbuild/core';

export default defineConfig({
  output: {
    assetPrefix: './',
    distPath: {
      root: 'build',
    },
  },
  source: {
    entry: {
      index: './examples/main.ts'
    }
  },
  html: {
    favicon: './examples/favicon.svg',
    template: './examples/index.html'
  }
});
