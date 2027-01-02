import { defineConfig } from '@rsbuild/core';
import { renderHeader } from './site/header/template';
import { generateDocs } from './site/docs/generate';

export default defineConfig({
  output: {
    assetPrefix: 'auto',
    distPath: { root: 'build' },
  },
  server: { publicDir: { name: 'site/public' } },
  source: {
    entry: {
      index: './site/main.ts',
      docs: { import: './site/docs/main.ts', html: false },
    },
  },
  html: {
    template: './site/index.html',
    templateParameters: { header: renderHeader('playground') },
  },
  dev: { watchFiles: { paths: ['docs/*.md', 'README.md', 'tests/README.md'], type: 'restart' } },
  tools: {
    async bundlerChain(chain, { HtmlPlugin }) {
      for (const page of await generateDocs()) {
        chain.plugin(page.filename).use(HtmlPlugin, [{
          filename: page.filename,
          template: './site/docs/template.html',
          templateParameters: { page, header: renderHeader(page.directory ? 'docs' : 'guide') },
          chunks: ['docs'],
        }]);
      }
    },
  },
});
