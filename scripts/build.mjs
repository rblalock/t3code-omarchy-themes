import { execFileSync } from "node:child_process";
import { cp, mkdtemp, mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import {
  catalogPath,
  humanizeThemeSlug,
  manifestPath,
  readJson,
  repoRoot,
  sha256,
  sourceConfigPath,
  stableJson,
  themesDirectory,
} from "./lib.mjs";

function parseArguments(argv) {
  const options = { check: false, source: null };

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--check") {
      options.check = true;
    } else if (argument === "--source") {
      const source = argv[index + 1];
      if (!source) throw new Error("--source needs an Omarchy checkout path.");
      options.source = resolve(source);
      index += 1;
    } else {
      throw new Error(`Unknown argument: ${argument}`);
    }
  }

  return options;
}

function run(command, args, options = {}) {
  return execFileSync(command, args, {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
    ...options,
  }).trim();
}

async function acquireSource(config, requestedSource, temporaryRoot) {
  if (requestedSource) {
    const actualCommit = run("git", ["-C", requestedSource, "rev-parse", "HEAD"]);
    if (actualCommit !== config.commit) {
      throw new Error(
        `Omarchy source is at ${actualCommit}, but sources/omarchy.json pins ${config.commit}.`,
      );
    }
    return requestedSource;
  }

  const source = join(temporaryRoot, "omarchy");
  await mkdir(source, { recursive: true });
  run("git", ["init", "--quiet", source]);
  run("git", ["-C", source, "remote", "add", "origin", config.repository]);
  run("git", ["-C", source, "fetch", "--quiet", "--depth=1", "origin", config.commit]);
  run("git", ["-C", source, "checkout", "--quiet", "--detach", "FETCH_HEAD"]);
  return source;
}

async function listOfficialThemes(source) {
  const themeRoot = join(source, "themes");
  const entries = await readdir(themeRoot, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

async function renderTheme(source, slug, temporaryRoot) {
  const themeSource = join(source, "themes", slug);
  const colorsPath = join(themeSource, "colors.toml");
  await stat(colorsPath).catch(() => {
    throw new Error(`Official theme ${slug} has no colors.toml.`);
  });

  const isolatedHome = join(temporaryRoot, "homes", slug);
  const stagedTheme = join(isolatedHome, ".local", "state", "omarchy", "current", "next-theme");
  await mkdir(stagedTheme, { recursive: true });
  await cp(themeSource, stagedTheme, { recursive: true });

  const environment = {
    ...process.env,
    HOME: isolatedHome,
    OMARCHY_PATH: source,
    PATH: `${join(source, "bin")}:${process.env.PATH ?? ""}`,
  };
  run("bash", [join(source, "bin", "omarchy-theme-set-templates")], { env: environment });

  const generatedPath = join(stagedTheme, "vscode-theme.json");
  const generated = JSON.parse(await readFile(generatedPath, "utf8"));
  const displayName = humanizeThemeSlug(slug);
  generated.name = `Omarchy — ${displayName}`;

  const contents = stableJson(generated);
  const colorsSource = await readFile(colorsPath, "utf8");
  return {
    contents,
    manifestEntry: {
      id: slug,
      name: generated.name,
      appearance: generated.type,
      file: `themes/${slug}.json`,
      source: `themes/${slug}/colors.toml`,
      sourceSha256: sha256(colorsSource),
      sha256: sha256(contents),
      colorCount: Object.keys(generated.colors ?? {}).length,
    },
  };
}

async function generate(config, source, temporaryRoot) {
  const slugs = await listOfficialThemes(source);
  const rendered = [];

  for (const slug of slugs) {
    rendered.push([slug, await renderTheme(source, slug, temporaryRoot)]);
  }

  const manifest = {
    schemaVersion: 1,
    format: "vscode-color-theme",
    compatibility: {
      t3code: ">=0.0.32",
    },
    source: {
      repository: config.repository,
      commit: config.commit,
    },
    themeCount: rendered.length,
    themes: rendered.map(([, theme]) => theme.manifestEntry),
  };

  const catalog = [
    "# Theme catalog",
    "",
    `${rendered.length} official Omarchy color themes generated for T3 Code.`,
    "",
    "| Theme | Appearance | Download |",
    "| --- | --- | --- |",
    ...rendered.map(([slug, theme]) => {
      const { appearance, name } = theme.manifestEntry;
      return `| ${name.replace("Omarchy — ", "")} | ${appearance} | [${slug}.json](themes/${slug}.json) |`;
    }),
    "",
  ].join("\n");

  return { catalog, manifest: stableJson(manifest), rendered };
}

async function assertCurrent(generated) {
  const differences = [];
  let committedManifest = null;

  try {
    committedManifest = await readFile(manifestPath, "utf8");
  } catch {
    differences.push("manifest.json is missing");
  }
  if (committedManifest !== null && committedManifest !== generated.manifest) {
    differences.push("manifest.json differs");
  }
  let committedCatalog = null;
  try {
    committedCatalog = await readFile(catalogPath, "utf8");
  } catch {
    differences.push("THEMES.md is missing");
  }
  if (committedCatalog !== null && committedCatalog !== generated.catalog) {
    differences.push("THEMES.md differs");
  }

  const expectedNames = new Set(generated.rendered.map(([slug]) => `${slug}.json`));
  let committedNames = [];
  try {
    committedNames = (await readdir(themesDirectory))
      .filter((name) => name.endsWith(".json"))
      .sort();
  } catch {
    differences.push("themes/ is missing");
  }

  for (const name of committedNames) {
    if (!expectedNames.has(name)) differences.push(`unexpected themes/${name}`);
  }

  for (const [slug, theme] of generated.rendered) {
    const path = join(themesDirectory, `${slug}.json`);
    let committed = null;
    try {
      committed = await readFile(path, "utf8");
    } catch {
      differences.push(`themes/${slug}.json is missing`);
    }
    if (committed !== null && committed !== theme.contents) {
      differences.push(`themes/${slug}.json differs`);
    }
  }

  if (differences.length > 0) {
    throw new Error(`Generated outputs are stale:\n- ${differences.join("\n- ")}`);
  }
}

async function writeGenerated(generated, temporaryRoot) {
  const stagedDirectory = join(repoRoot, `.generated-${basename(temporaryRoot)}`);
  await rm(stagedDirectory, { recursive: true, force: true });
  await mkdir(stagedDirectory, { recursive: true });

  for (const [slug, theme] of generated.rendered) {
    await writeFile(join(stagedDirectory, `${slug}.json`), theme.contents);
  }

  const previousDirectory = join(repoRoot, `.generated-previous-${process.pid}`);
  await rm(previousDirectory, { recursive: true, force: true });
  try {
    await rename(themesDirectory, previousDirectory);
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
  try {
    await rename(stagedDirectory, themesDirectory);
  } catch (error) {
    try {
      await rename(previousDirectory, themesDirectory);
    } catch {
      // Preserve the original error; the previous directory remains recoverable.
    }
    throw error;
  }
  await rm(previousDirectory, { recursive: true, force: true });
  await writeFile(manifestPath, generated.manifest);
  await writeFile(catalogPath, generated.catalog);
}

export async function main(argv = process.argv.slice(2)) {
  const options = parseArguments(argv);
  const config = await readJson(sourceConfigPath);
  const temporaryRoot = await mkdtemp(join(tmpdir(), "omarchy-t3code-themes-"));

  try {
    const source = await acquireSource(config, options.source, temporaryRoot);
    const generated = await generate(config, source, temporaryRoot);
    if (options.check) {
      await assertCurrent(generated);
      console.log(`Verified ${generated.rendered.length} generated themes against ${config.commit}.`);
    } else {
      await writeGenerated(generated, temporaryRoot);
      console.log(`Generated ${generated.rendered.length} themes from Omarchy ${config.commit}.`);
    }
  } finally {
    await rm(temporaryRoot, { recursive: true, force: true });
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
