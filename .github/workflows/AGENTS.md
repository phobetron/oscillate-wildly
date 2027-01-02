# Documentation build and GitHub Pages

## Keep the site static

Start with `rsbuild.config.ts`. Preserve the normal relationship between source
files and public URLs. Keep the playground in `site/index.html` at the site root.
Use `site/docs/template.html` only for Markdown pages.

- `site/docs/generate.ts` turns `docs/index.md` into `docs/index.html` and each
  guide into a sibling `.html` file with the same name. The project and test
  READMEs become `docs/overview.html` and `docs/tests.html`.
- Generate headings, navigation, links and highlighted code at build time.
  Keep Markdown parsing and `site/docs/code.ts` out of browser bundles. Preserve
  build failures for missing index entries, duplicate paths and broken links
  or heading fragments.
- Use relative links and assets so the same output works at `/` and
  `/oscillate-wildly/`. Rsbuild copies `site/public/` directly to the site root.
  Avoid post-build moves or URL rewrites.

## Validate and deploy

Run `pnpm typecheck` and `pnpm build:site`. Inspect `build/` with `pnpm preview`.
For routing or asset changes, run `pnpm test:browser` to exercise the project
path and links with JavaScript disabled.

Keep generated HTML out of Git and separate from the library in `dist/`.
Exclude `docs/AGENTS.md` from page generation. When changing file discovery,
check that `build/docs/` contains every public guide and no instruction pages.

[The Pages workflow](deploy.yml) runs on pushes to `main` and manual dispatch.
It installs with the frozen lockfile, typechecks, builds the site and uploads
only `build/`. Keep deployment restricted to `main` and the `github-pages`
environment. Only the deploy job needs Pages and ID token write permissions.
Get explicit authorization before pushing or triggering a deployment.
