# Contributing

Theme outputs are generated from the official Omarchy source. Do not edit files under `themes/`,
`THEMES.md`, or `manifest.json` by hand.

For an Omarchy source update:

1. Change the pinned commit in `sources/omarchy.json`.
2. Run `npm run build`.
3. Run `npm test`.
4. Review and commit the source pin, catalog, manifest, and generated theme changes together.

Keep this collection limited to official themes from `basecamp/omarchy`. Personal and third-party
themes should live in separate collections so provenance remains clear.
