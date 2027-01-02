# Documentation structure and writing

This guidance covers `docs/`, the project `README.md` and `tests/README.md`.

## Put each topic where readers look for it

Use [the index](index.md) as the single source for grouping, link labels and
reading order. Its second-level headings and links drive the sidebar, breadcrumbs
and previous/next links. List each guide once, with a short description of what
the reader can do there.

- **Get started** gives readers a working first example, an overview of the
  library in the project README and a guide to the playground.
- **Use the library** covers motion settings, renderer integration and migration.
  Keep previous APIs, comparisons with earlier behavior and upgrade steps in
  [the migration guide](migration.md). Elsewhere, describe the current API.
- **Contribute** covers development, testing in `tests/README.md` and rendering
  internals. Keep contributor procedures out of consumer walkthroughs.

Extend the relevant guide before adding a page. For a new topic, use a short
lowercase, hyphen-separated filename in `docs/`. Use one `#` title and descriptive
`##` headings. These headings become the guide’s “On this page” links.

## Write for someone new to the subject

Lead with the result. Explain unfamiliar terms in plain language when first
used. Give units, ranges and defaults where they help readers choose a value.
Show who advances time, draws each frame and stops the animation when relevant.
Link to the detailed reference instead of repeating it.

Use fenced, language-labelled examples with public imports. Check examples
against the current package exports and types. Run changed examples and confirm
the described result. Make any setup or omitted context clear.

Use relative Markdown links and GitHub heading fragments. For repository files
outside the package, use GitHub links as in the index’s Testing entry. Update
incoming links when renaming files or headings. Run `pnpm build:site` to check
the index, destinations and fragments.
