import { execFileSync } from "node:child_process";
import { cp, mkdtemp, mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import {
  catalogPath,
  communityPalettesDirectory,
  communitySourceConfigPath,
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

async function renderTheme(templateSource, definition, temporaryRoot) {
  const colorsPath = join(definition.themeSource, "colors.toml");
  await stat(colorsPath).catch(() => {
    throw new Error(`${definition.collection} theme ${definition.id} has no colors.toml.`);
  });

  const isolatedHome = join(temporaryRoot, "homes", definition.collection, definition.id);
  const stagedTheme = join(isolatedHome, ".local", "state", "omarchy", "current", "next-theme");
  await mkdir(stagedTheme, { recursive: true });
  await cp(definition.themeSource, stagedTheme, { recursive: true });

  const environment = {
    ...process.env,
    HOME: isolatedHome,
    OMARCHY_PATH: templateSource,
    PATH: `${join(templateSource, "bin")}:${process.env.PATH ?? ""}`,
  };
  run("bash", [join(templateSource, "bin", "omarchy-theme-set-templates")], {
    env: environment,
  });

  const generatedPath = join(stagedTheme, "vscode-theme.json");
  const generated = JSON.parse(await readFile(generatedPath, "utf8"));
  generated.name = `Omarchy — ${definition.name}`;

  const contents = stableJson(generated);
  const colorsSource = await readFile(colorsPath, "utf8");
  return {
    contents,
    manifestEntry: {
      id: definition.id,
      name: generated.name,
      collection: definition.collection,
      appearance: generated.type,
      file: `themes/${definition.id}.json`,
      license: definition.license,
      copyright: definition.copyright,
      source: definition.source,
      sourceSha256: sha256(colorsSource),
      sha256: sha256(contents),
      colorCount: Object.keys(generated.colors ?? {}).length,
    },
  };
}

async function officialDefinitions(config, source) {
  const slugs = await listOfficialThemes(source);
  return slugs.map((slug) => ({
    id: slug,
    name: humanizeThemeSlug(slug),
    collection: "official",
    license: "MIT",
    copyright: "Copyright (c) David Heinemeier Hansson",
    themeSource: join(source, "themes", slug),
    source: {
      kind: "official",
      repository: config.repository,
      commit: config.commit,
      path: `themes/${slug}/colors.toml`,
    },
  }));
}

function communityDefinitions(config) {
  if (config.schemaVersion !== 1 || !Array.isArray(config.themes)) {
    throw new Error("sources/community.json has an unsupported schema.");
  }

  return [...config.themes]
    .sort((left, right) => left.id.localeCompare(right.id))
    .map((entry) => {
      const palettePath = resolve(repoRoot, entry.palette);
      if (!palettePath.startsWith(`${communityPalettesDirectory}/`)) {
        throw new Error(`${entry.id} palette must be inside sources/community/.`);
      }
      if (entry.license !== "MIT") {
        throw new Error(`${entry.id} is not licensed for this MIT collection.`);
      }

      return {
        id: entry.id,
        name: entry.name,
        collection: "community",
        license: entry.license,
        copyright: entry.copyright,
        themeSource: dirname(palettePath),
        source: {
          kind: "community",
          palette: entry.palette,
          ...(entry.upstream ? { upstream: entry.upstream } : {}),
          ...(entry.note ? { note: entry.note } : {}),
        },
      };
    });
}

function catalogTable(themes, includeSource) {
  const headings = includeSource
    ? ["| Theme | Appearance | Source | Download |", "| --- | --- | --- | --- |"]
    : ["| Theme | Appearance | Download |", "| --- | --- | --- |"];

  const rows = themes.map(([slug, theme]) => {
    const { appearance, name, source } = theme.manifestEntry;
    const displayName = name.replace("Omarchy — ", "");
    if (!includeSource) {
      return `| ${displayName} | ${appearance} | [${slug}.json](themes/${slug}.json) |`;
    }

    const sourceLinks = [`[palette](${source.palette})`];
    if (source.upstream) {
      sourceLinks.push(
        `[upstream](${source.upstream.repository.replace(/\.git$/, "")}/tree/${source.upstream.commit})`,
      );
    }
    return `| ${displayName} | ${appearance} | ${sourceLinks.join(", ")} | [${slug}.json](themes/${slug}.json) |`;
  });

  return [...headings, ...rows];
}

async function generate(omarchyConfig, communityConfig, source, temporaryRoot) {
  const definitions = [
    ...(await officialDefinitions(omarchyConfig, source)),
    ...communityDefinitions(communityConfig),
  ];
  const ids = new Set();
  for (const definition of definitions) {
    if (ids.has(definition.id)) throw new Error(`Duplicate theme id: ${definition.id}`);
    ids.add(definition.id);
  }

  const rendered = [];
  for (const definition of definitions) {
    rendered.push([
      definition.id,
      await renderTheme(source, definition, temporaryRoot),
    ]);
  }

  const official = rendered.filter(([, theme]) => theme.manifestEntry.collection === "official");
  const community = rendered.filter(([, theme]) => theme.manifestEntry.collection === "community");
  const manifest = {
    schemaVersion: 2,
    format: "vscode-color-theme",
    compatibility: {
      t3code: ">=0.0.32",
    },
    sources: {
      omarchy: {
        repository: omarchyConfig.repository,
        commit: omarchyConfig.commit,
      },
      community: "sources/community.json",
    },
    collections: {
      official: official.length,
      community: community.length,
    },
    themeCount: rendered.length,
    themes: rendered.map(([, theme]) => theme.manifestEntry),
  };

  const catalog = [
    "# Theme catalog",
    "",
    `${rendered.length} Omarchy color themes generated for T3 Code: ${official.length} official and ${community.length} community themes.`,
    "",
    "## Official Omarchy themes",
    "",
    ...catalogTable(official, false),
    "",
    "## Community themes",
    "",
    "Community themes are included only when their palette has compatible redistribution terms and traceable attribution.",
    "",
    ...catalogTable(community, true),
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
  const omarchyConfig = await readJson(sourceConfigPath);
  const communityConfig = await readJson(communitySourceConfigPath);
  const temporaryRoot = await mkdtemp(join(tmpdir(), "omarchy-t3code-themes-"));

  try {
    const source = await acquireSource(omarchyConfig, options.source, temporaryRoot);
    const generated = await generate(omarchyConfig, communityConfig, source, temporaryRoot);
    if (options.check) {
      await assertCurrent(generated);
      console.log(
        `Verified ${generated.rendered.length} generated themes against ${omarchyConfig.commit}.`,
      );
    } else {
      await writeGenerated(generated, temporaryRoot);
      console.log(
        `Generated ${generated.rendered.length} themes from Omarchy ${omarchyConfig.commit}.`,
      );
    }
  } finally {
    await rm(temporaryRoot, { recursive: true, force: true });
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
