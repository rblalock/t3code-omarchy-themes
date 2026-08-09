# Contributing

Theme outputs are generated from pinned source palettes. Do not edit files under `themes/`,
`THEMES.md`, or `manifest.json` by hand.

For an Omarchy source update:

1. Change the pinned commit in `sources/omarchy.json`.
2. Run `npm run build`.
3. Run `npm test`.
4. Review and commit the source pin, catalog, manifest, and generated theme changes together.

For a community theme:

1. Confirm that the author has granted redistribution under MIT or another compatible permissive
   license. Do not assume that a public GitHub repository grants reuse rights.
2. Add the palette as `sources/community/<theme-id>/colors.toml`.
3. Add its author, license, upstream repository and pinned commit, and any local variant notes to
   `sources/community.json`.
4. Add the required copyright and license notice to `NOTICE`.
5. Run `npm run build` and `npm test`.

GPL themes are intentionally excluded so the repository and every generated output can remain
MIT-compatible. Keep official and community entries in their separate manifest collections so
provenance remains clear.
