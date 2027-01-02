# Development

[Consumer quickstart](./quickstart.md) · [Library overview](../README.md)

Use these commands to work on the library or run its playground locally.

## Run the playground

Use Node.js 20.19 or later and pnpm. The repository's `packageManager` field pins
the pnpm version used for development.

```sh
git clone https://github.com/phobetron/oscillate-wildly.git
cd oscillate-wildly
pnpm install
pnpm dev
```

Open the local URL printed by Rsbuild. Try the [playground controls](./playground.md)
to compare seven motions across four renderers. The
[site source](https://github.com/phobetron/oscillate-wildly/tree/main/site)
shows how to start, replace and stop animations. You can also
[open the hosted playground](https://phobetron.github.io/oscillate-wildly/).

### Editing the playground

The playground is `site/index.html`. Its controls and animation run from
`site/main.ts`. The playground and docs share the markup, styles and mobile
navigation in `site/header/`.

The shared controls in `site/ui/` also power the Light Sprite demo.
Keep the files identical when updating shared controls, validation and layout.
`index.css` imports the styles and `bindUI()` connects theme switching, range
fills and keyboard navigation. `site/public/theme.js` sets the initial
theme before the page appears. `site/ui/theme.ts` handles the toggle and
system changes. Keep playground-specific layout in `site/styles.css` and
renderer artwork in `site/stage.css` so either can change independently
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
site before running. The
[test guide](https://github.com/phobetron/oscillate-wildly/blob/main/tests/README.md)
explains suite responsibilities, focused commands and failure artifacts.

`pnpm build` writes JavaScript modules and TypeScript declarations to `dist/`.
`pnpm pack` runs the build through `prepack` and creates a local archive with
the consumer documentation. It does not publish the package.

## GitHub Pages

The [playground](https://phobetron.github.io/oscillate-wildly/) opens at the site
root. The [documentation index](./index.md) opens at `/docs/`.

| Source | Published file |
| --- | --- |
| `site/index.html` | `index.html` |
| `docs/index.md` | `docs/index.html` |
| `docs/quickstart.md` | `docs/quickstart.html` |
| `README.md` | `docs/overview.html` |
| `tests/README.md` | `docs/tests.html` |

Guides in `docs/` keep their filenames with an `.html` extension. Only Markdown
pages use `site/docs/template.html`. Rsbuild copies files from `site/public/`
to the site root unchanged.

1. Edit a guide in `docs/`. For a new page, add a Markdown file with one
   top-level heading and link it under a section in `docs/index.md`. The
   index sets the navigation order. Use relative Markdown links, including heading
   fragments, so they also work on GitHub.
2. Run `pnpm dev` to check your changes. The site build converts Markdown
   links to HTML and checks local targets and heading IDs.
3. Run `pnpm build:site` and `pnpm preview` to inspect the static site.
   `pnpm test:browser` checks navigation under `/oscillate-wildly/`.

GitHub Actions builds and uploads only `build/` on pushes to `main` or
manual runs. Only `main` can deploy. Generated HTML stays out of Git.
Keep Playwright output in `test-results/` and temporary files in `tmp/`.

## Capture previews

```sh
pnpm preview:capture /tmp/oscillate-preview
```

This uses the browser tests' Chromium setup. Review the WebGL, DOM and mobile
screenshots in `/tmp/oscillate-preview` by hand.
