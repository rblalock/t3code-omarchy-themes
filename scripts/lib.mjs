import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile, readdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const themesDirectory = resolve(repoRoot, "themes");
export const manifestPath = resolve(repoRoot, "manifest.json");
export const catalogPath = resolve(repoRoot, "THEMES.md");
export const sourceConfigPath = resolve(repoRoot, "sources", "omarchy.json");
export const communitySourceConfigPath = resolve(repoRoot, "sources", "community.json");
export const communityPalettesDirectory = resolve(repoRoot, "sources", "community");
export const maxThemeFileBytes = 256 * 1024;

export async function readJson(path) {
  return JSON.parse(await readFile(path, "utf8"));
}

export function stableJson(value) {
  return `${JSON.stringify(value, null, 2)}\n`;
}

export function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

export function humanizeThemeSlug(slug) {
  return slug
    .split("-")
    .filter(Boolean)
    .map((part) => `${part.slice(0, 1).toUpperCase()}${part.slice(1)}`)
    .join(" ");
}

export async function listJsonThemeFiles() {
  if (!existsSync(themesDirectory)) return [];
  return (await readdir(themesDirectory, { withFileTypes: true }))
    .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
    .map((entry) => entry.name)
    .sort();
}

export function isSupportedColor(value) {
  return (
    typeof value === "string" &&
    (/^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value) ||
      /^color\(\s*(?:display-p3|srgb)\s+[^)]+\)$/i.test(value))
  );
}
