# Omarchy themes for T3 Code

Official and selected community Omarchy color themes, packaged as JSON files that T3 Code can
import.

This repository contains colors only. It does not include or modify Omarchy wallpapers, fonts,
icons, application settings, or desktop configuration. It also does not automatically switch T3
Code when the active Omarchy theme changes.

## Install a theme

1. Download a JSON file from [`themes/`](themes/).
2. Open T3 Code.
3. Go to **Settings → Appearance → Import theme**.
4. Select or drop the JSON file.

T3 Code also accepts several files in one import, so you can select multiple downloaded themes and
install them together.

Every imported theme is named `Omarchy — <Theme Name>` to keep the collection recognizable and to
avoid collisions between themes.

## Included themes

Browse the human-readable [`THEMES.md`](THEMES.md) catalog or the generated
[`manifest.json`](manifest.json). The manifest is the canonical machine-readable index. It records
every theme's collection, appearance, license, provenance, source checksum, and output checksum.

The catalog currently has two collections:

- **Official:** themes generated from the pinned `basecamp/omarchy` source revision.
- **Community:** committed palette snapshots with traceable authorship and MIT-compatible
  redistribution terms. This includes TAC 1, TAC USA, and Rick Blalock's locally refined Mars
  palette.

Community themes without a redistribution license are not copied into this repository. GPL themes
are also kept out so every downloadable file can remain under MIT-compatible terms.

## How generation works

The build uses Omarchy's own pinned source checkout, semantic color resolver, and generated VS Code
theme template. Official palettes come from that checkout. Community palettes are committed under
[`sources/community/`](sources/community/) and described in
[`sources/community.json`](sources/community.json), including upstream commits and variant notes.
T3 Code already knows how to import VS Code color themes and translate their workbench colors into
its application theme roles.

Generated JSON is committed intentionally. People installing a theme need only the selected file;
they do not need Node.js, Omarchy, or this build system.

Requirements for maintainers:

- Node.js 22 or newer
- Git
- Bash and standard Unix tools used by Omarchy's theme generator

Build from the pinned Omarchy revision:

```bash
npm run build
```

Build using an existing checkout at the exact pinned commit:

```bash
node scripts/build.mjs --source /path/to/omarchy
```

Verify the committed collection and reproduce it from the pinned source:

```bash
npm test
```

To update the official collection, change the commit in
[`sources/omarchy.json`](sources/omarchy.json). To add or update a community theme, commit its
`colors.toml` snapshot and update [`sources/community.json`](sources/community.json). Then run the
build and verification commands and review the source, catalog, manifest, and theme changes
together.

## Compatibility

The files use the VS Code color-theme format supported by T3 Code v0.0.32 and newer. T3 Code derives
some of its application-specific roles from these source colors. Its current theme schema does not
expose the complete 16-color terminal ANSI palette, so terminal background, foreground, cursor, and
selection follow Omarchy while individual ANSI colors remain T3 Code-controlled.

## Attribution

Omarchy is copyright David Heinemeier Hansson and released under the MIT License. Community themes
retain their author attribution. T3 Code is copyright T3 Tools Inc. and released under the MIT
License. See [`NOTICE`](NOTICE) for source links and attribution details.

This is an independent compatibility project. It is not an official release of Omarchy or T3 Code.

## License

The generator and repository documentation are released under the [MIT License](LICENSE). Generated
theme files are derived from Omarchy's MIT-licensed template and the attributed MIT community
palettes listed in the manifest. Required notices are reproduced in [`NOTICE`](NOTICE).
