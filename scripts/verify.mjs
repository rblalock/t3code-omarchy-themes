import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import {
  communitySourceConfigPath,
  isSupportedColor,
  listJsonThemeFiles,
  manifestPath,
  maxThemeFileBytes,
  readJson,
  repoRoot,
  sha256,
  sourceConfigPath,
  themesDirectory,
} from "./lib.mjs";

const requiredColors = [
  "editor.background",
  "foreground",
  "focusBorder",
  "sideBar.background",
  "terminal.background",
  "terminal.foreground",
];

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function equal(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

export async function main() {
  const omarchySource = await readJson(sourceConfigPath);
  const communitySource = await readJson(communitySourceConfigPath);
  const manifest = await readJson(manifestPath);
  const files = await listJsonThemeFiles();

  assert(manifest.schemaVersion === 2, "Unsupported manifest schemaVersion.");
  assert(manifest.format === "vscode-color-theme", "Unexpected generated theme format.");
  assert(
    manifest.sources?.omarchy?.repository === omarchySource.repository,
    "Manifest Omarchy repository drifted.",
  );
  assert(
    manifest.sources?.omarchy?.commit === omarchySource.commit,
    "Manifest Omarchy commit drifted.",
  );
  assert(
    manifest.sources?.community === "sources/community.json",
    "Manifest community source drifted.",
  );
  assert(manifest.themeCount === manifest.themes?.length, "Manifest themeCount is incorrect.");
  assert(files.length === manifest.themeCount, "Theme file count does not match the manifest.");

  const communityById = new Map();
  for (const source of communitySource.themes ?? []) {
    assert(!communityById.has(source.id), `Duplicate community source id: ${source.id}`);
    communityById.set(source.id, source);
  }

  const ids = new Set();
  const names = new Set();
  const manifestFiles = new Set();
  const collectionCounts = { official: 0, community: 0 };

  for (const entry of manifest.themes) {
    assert(!ids.has(entry.id), `Duplicate theme id: ${entry.id}`);
    assert(!names.has(entry.name), `Duplicate theme name: ${entry.name}`);
    assert(!manifestFiles.has(entry.file), `Duplicate theme file: ${entry.file}`);
    ids.add(entry.id);
    names.add(entry.name);
    manifestFiles.add(entry.file);

    assert(
      entry.collection === "official" || entry.collection === "community",
      `${entry.id} has an invalid collection.`,
    );
    collectionCounts[entry.collection] += 1;
    assert(entry.license === "MIT", `${entry.id} is not MIT licensed.`);
    assert(typeof entry.copyright === "string", `${entry.id} lacks copyright attribution.`);

    if (entry.collection === "official") {
      assert(entry.source?.kind === "official", `${entry.id} has invalid official provenance.`);
      assert(
        entry.source.repository === omarchySource.repository,
        `${entry.id} official source repository drifted.`,
      );
      assert(
        entry.source.commit === omarchySource.commit,
        `${entry.id} official source commit drifted.`,
      );
      assert(
        entry.source.path === `themes/${entry.id}/colors.toml`,
        `${entry.id} official source path drifted.`,
      );
    } else {
      const source = communityById.get(entry.id);
      assert(source, `${entry.id} is missing from sources/community.json.`);
      assert(entry.name === `Omarchy — ${source.name}`, `${entry.id} community name drifted.`);
      assert(entry.license === source.license, `${entry.id} community license drifted.`);
      assert(entry.copyright === source.copyright, `${entry.id} copyright drifted.`);
      assert(entry.source?.kind === "community", `${entry.id} has invalid community provenance.`);
      assert(entry.source.palette === source.palette, `${entry.id} palette path drifted.`);
      assert(equal(entry.source.upstream, source.upstream), `${entry.id} upstream source drifted.`);
      assert(entry.source.note === source.note, `${entry.id} source note drifted.`);

      const palette = await readFile(resolve(repoRoot, source.palette), "utf8");
      assert(sha256(palette) === entry.sourceSha256, `${entry.id} palette checksum drifted.`);
      communityById.delete(entry.id);
    }

    const expectedFile = `themes/${entry.id}.json`;
    assert(entry.file === expectedFile, `${entry.id} has unexpected file path ${entry.file}.`);
    const path = join(themesDirectory, `${entry.id}.json`);
    const contents = await readFile(path, "utf8");
    const bytes = Buffer.byteLength(contents);
    const theme = JSON.parse(contents);

    assert(bytes <= maxThemeFileBytes, `${entry.file} exceeds T3 Code's import limit.`);
    assert(!contents.includes("{{"), `${entry.file} contains unresolved template tokens.`);
    assert(sha256(contents) === entry.sha256, `${entry.file} checksum does not match manifest.`);
    assert(theme.name === entry.name, `${entry.file} name does not match manifest.`);
    assert(theme.name.startsWith("Omarchy — "), `${entry.file} lacks the Omarchy name prefix.`);
    assert(theme.name.length <= 48, `${entry.file} name exceeds T3 Code's 48-character limit.`);
    assert(theme.type === "light" || theme.type === "dark", `${entry.file} has invalid type.`);
    assert(theme.type === entry.appearance, `${entry.file} appearance does not match manifest.`);
    assert(theme.colors && typeof theme.colors === "object", `${entry.file} has no colors object.`);
    assert(
      Object.keys(theme.colors).some((key) => key.includes(".")),
      `${entry.file} is not recognizable as a VS Code theme.`,
    );
    assert(
      Object.keys(theme.colors).length === entry.colorCount,
      `${entry.file} color count does not match manifest.`,
    );

    for (const color of requiredColors) {
      assert(isSupportedColor(theme.colors[color]), `${entry.file} has invalid ${color}.`);
    }
  }

  assert(communityById.size === 0, "A community source is missing from the manifest.");
  assert(
    manifest.collections?.official === collectionCounts.official,
    "Official collection count is incorrect.",
  );
  assert(
    manifest.collections?.community === collectionCounts.community,
    "Community collection count is incorrect.",
  );

  for (const file of files) {
    assert(manifestFiles.has(`themes/${file}`), `themes/${file} is missing from manifest.`);
  }

  console.log(
    `Verified ${files.length} T3 Code-importable themes (${collectionCounts.official} official, ${collectionCounts.community} community).`,
  );
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
