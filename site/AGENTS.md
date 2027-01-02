# Documentation UX

## Follow the personal site’s design system

Use the [design reference](https://charleshudson.com/design/) and its source
in `~/Projects/personal/charleshudson.com` to decide how the docs should look
and behave. Check the matching component and its rendered context before
changing it. Avoid introducing visual treatments without a reference or an
explicit design decision from the user.

In the personal site’s `src/` directory, consult only the relevant sources.

- `app.css` and `lib/styles/shadcn.css` define typography, spacing, colors and
  component states for both themes.
- `routes/design/` and `lib/components/design/` show the directory, guide layout,
  reference sidebar and source code blocks.
- `lib/components/SiteHeader.svelte` and `ThemeToggle.svelte` show site navigation
  and theme controls.

Implement those patterns locally with HTML, CSS and TypeScript. Keep the
personal site independent of this build. Use `site/header/` for the shared
playground and documentation header. Keep guide-specific styles and behavior
in `site/docs/`. Preserve the shared theme preference across navigation.

## Keep every page usable

- The page must never scroll horizontally. Only code blocks and tables may
  scroll sideways, each inside its own container. Let long links and inline
  code wrap. Fix the element causing overflow instead of clipping the page.
- Keep the skip link, visible keyboard focus, current page and section links.
  Reuse the same navigation in mobile dialogs. Check Escape and focus return.
- Keep code readable in both themes. Wrap is optional and Copy must preserve
  the original source without line numbers.

For UX changes, use the built-in browser against localhost. Check the playground,
index and an affected guide on desktop and mobile, including 320 CSS pixels.
Try both themes, keyboard navigation and a wide example or table. Use
`pnpm test:browser` for repeatable checks in `tests/browser/pages.test.ts`.
