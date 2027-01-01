# Development

[Consumer quickstart](./quickstart.md) · [README](../README.md)

These commands are for a checkout of the library repository. Applications that
only consume the package can follow the quickstart instead.

## Run the playground

Use Node.js 20.19 or later and pnpm. The repository's `packageManager` field pins
the pnpm version used for development.

```sh
git clone https://github.com/phobetron/oscillate-wildly.git
cd oscillate-wildly
pnpm install
pnpm dev
```

Open the local URL printed by Rsbuild. The playground switches among all seven
motions and four renderers. See [playground controls](./playground.md) for the
meaning of its settings. The
[example source](https://github.com/phobetron/oscillate-wildly/tree/main/examples)
shows mounting, replacing and disposing controllers. You can also
[open the hosted playground](https://phobetron.github.io/oscillate-wildly/).

The standalone playground uses native controls and local styles.
`examples/ui/` contains the same portable modules as the Light Sprite demo.
Keep the files identical when updating shared controls, validation and layout.
`index.css` imports the styles and `bindUI()` connects theme switching, range
fills and keyboard navigation. The head script in `examples/index.html` sets
the initial mode before paint. `examples/ui/theme.ts` handles the toggle and
system changes. Keep playground-specific layout in `examples/styles.css` and
renderer artwork in `examples/stage.css` so either can change independently
of the UI.

## Build and validate

```sh
pnpm build
pnpm typecheck
pnpm test
pnpm test:list
pnpm exec playwright install chromium
pnpm test:browser
```

The Chromium installation is a one-time setup. Alternatively, set `CHROME_PATH`
to an installed Chrome/Chromium executable. Browser tests build the library and
example before running. The
[test guide](https://github.com/phobetron/oscillate-wildly/blob/main/tests/README.md)
explains suite responsibilities, focused commands and failure artifacts.

`pnpm build` writes ESM modules and TypeScript declarations to `dist/`.
`pnpm pack` creates a local package archive and runs the build through `prepack`;
it does not publish the package. The archive includes the consumer documentation.

## GitHub Pages

Run `pnpm build:demo` to generate the playground in `build/` and `pnpm preview`
to serve it locally. GitHub Actions deploys only `build/` from `main` on push
or manual dispatch. Relative assets work under `/oscillate-wildly/`.
Keep Playwright output in `test-results/` and temporary files in `tmp/`.

## Capture previews

```sh
pnpm preview:capture /tmp/oscillate-preview
```

This creates WebGL, DOM and mobile screenshots for human inspection. It is a
separate utility, not an automated visual comparison. Use the same Chromium
setup as the browser tests.
