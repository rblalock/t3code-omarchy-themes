import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import {
  isSupportedColor,
  listJsonThemeFiles,
  manifestPath,
  maxThemeFileBytes,
  readJson,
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

export async function main() {
  const source = await readJson(sourceConfigPath);
  const manifest = await readJson(manifestPath);
  const files = await listJsonThemeFiles();

  assert(manifest.schemaVersion === 1, "Unsupported manifest schemaVersion.");
  assert(manifest.format === "vscode-color-theme", "Unexpected generated theme format.");
  assert(manifest.source?.repository === source.repository, "Manifest source repository drifted.");
  assert(manifest.source?.commit === source.commit, "Manifest source commit drifted.");
  assert(manifest.themeCount === manifest.themes?.length, "Manifest themeCount is incorrect.");
  assert(files.length === manifest.themeCount, "Theme file count does not match the manifest.");

  const ids = new Set();
  const names = new Set();
  const manifestFiles = new Set();

  for (const entry of manifest.themes) {
    assert(!ids.has(entry.id), `Duplicate theme id: ${entry.id}`);
    assert(!names.has(entry.name), `Duplicate theme name: ${entry.name}`);
    assert(!manifestFiles.has(entry.file), `Duplicate theme file: ${entry.file}`);
    ids.add(entry.id);
    names.add(entry.name);
    manifestFiles.add(entry.file);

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

  for (const file of files) {
    assert(manifestFiles.has(`themes/${file}`), `themes/${file} is missing from manifest.`);
  }

  console.log(`Verified ${files.length} T3 Code-importable Omarchy themes.`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
