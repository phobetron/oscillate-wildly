# Documentation

Read only the guides relevant to the task. Follow all that apply when a change crosses areas.

- [Information architecture and authoring](docs/AGENTS.md) for guides, the documentation index and both READMEs.
- [Documentation UX](site/AGENTS.md) for the design system, navigation, responsive layout and shared playground header.
- [Building and publishing documentation](.github/workflows/AGENTS.md) for the generator, Rsbuild configuration and GitHub Pages workflow.

# Package releases

Never publish from a dirty working tree or an unpushed commit. Complete these steps in order, even when the registry would accept the package earlier.

1. Update the version and documentation, validate the changes as described in `docs/development.md`, and commit all release inputs.
2. Create an annotated `v<version>` tag on that commit. Push the release branch and tag to GitHub and verify that both remote refs resolve to the release commit.
3. Build and pack from a clean checkout of the verified tag. Check the package version, exports and archive contents before publishing that exact archive to npm.
4. Verify the published version and integrity against the archive before updating consumers.

If a required push or publication lacks authorization, stop and request it. Never publish first and commit, tag or push afterward.
