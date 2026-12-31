import { describeOutcome, runProcess } from "@dzack/external-process/run-process";
import type { TikzRenderResult as TikzResult } from "@dzack/pandoc-editor/tikz/types";
import { createHash } from "crypto";
import { readdir, readFile } from "fs/promises";
import path from "path";
import { type InputLookup, isDirectory, isFile } from "./internal/input-lookups";
import { maskTexComments, texCommandDeclarationEntries } from "./tex-command-declarations";

export async function resolveTikzInput(
  input: string,
  document: string,
  config: TikzRenderConfig,
): Promise<string> {
  const filter = path.join(config.tikzAssetDir, TIKZ_FILTER);
  const result = await runProcess({
    command: "pandoc",
    args: ["-f", "markdown", "-t", "plain", "--lua-filter", filter],
    input: "",
    env: {
      ...config.env,
      PANDOC_DIR: config.tikzAssetDir,
      PANDOC_DOC_PATH: document,
      FIGURES_SOURCE_DIR: figuresSourceDir(config),
      TIKZ_EDIT_INPUT: input,
    },
    timeLimitMs: config.timeoutMs,
    waitForGroup: true,
  });
  if (result.ended !== "exit" || result.code !== 0) {
    throw new Error(`Resolving ${input} from ${document}: ${describeOutcome("pandoc", result)}`);
  }
  const selected: unknown = JSON.parse(result.stdout);
  if (typeof selected !== "string" || !path.isAbsolute(selected)) {
    throw new Error(`${filter} returned no absolute input path for ${input} in ${document}`);
  }
  return selected;
}

export const TIKZ_FILTER = "filters/tikzcd.lua";

export const TIKZ_RENDER_PROTOCOL = 4;
const TIKZ_RENDER_PROTOCOL_LINE_RE =
  /^(?:local|--) ZETTLR_TIKZ_RENDER_PROTOCOL[ \t]*=[ \t]*(\d+)[ \t]*\r?$/m;

async function hasTikzFilter(dataDir: string): Promise<boolean> {
  return await isFile(path.join(dataDir, TIKZ_FILTER));
}

export async function tikzRenderProtocolVersion(dataDir: string): Promise<number | undefined> {
  if (!(await hasTikzFilter(dataDir))) {
    return undefined;
  }
  const filter = await readFile(path.join(dataDir, TIKZ_FILTER), "utf8");
  const match = TIKZ_RENDER_PROTOCOL_LINE_RE.exec(filter);
  return match === null ? undefined : Number(match[1]);
}

async function assertSupportedTikzDataDir(dataDir: string, label: string): Promise<void> {
  if (!(await hasTikzFilter(dataDir))) {
    throw new Error(`${label} ${dataDir} is missing ${TIKZ_FILTER}`);
  }
  const protocol = await tikzRenderProtocolVersion(dataDir);
  if (protocol !== TIKZ_RENDER_PROTOCOL) {
    throw new Error(
      `${label} ${dataDir} uses TikZ renderer protocol ${protocol === undefined ? "unknown" : protocol}, ` +
        `but the TikZ renderer requires protocol ${TIKZ_RENDER_PROTOCOL}. Update the TikZ filter in that directory.`,
    );
  }
}

export async function resolveTikzDataDir(configuredDir: string, homeDir: string): Promise<string> {
  if (configuredDir !== "") {
    await assertSupportedTikzDataDir(configuredDir, "Configured TikZ data directory");
    return configuredDir;
  }

  const userPandocDir = path.join(homeDir, ".pandoc");
  if (await hasTikzFilter(userPandocDir)) {
    await assertSupportedTikzDataDir(userPandocDir, "Shared Pandoc data tree");
    return userPandocDir;
  }

  throw new Error(
    `TikZ rendering requires the shared Pandoc data tree ${userPandocDir} to contain ${TIKZ_FILTER}` +
      "; the renderer does not substitute a private filter copy for missing shared Pandoc configuration.",
  );
}

export async function resolveTikzTemplatePath(homeDir: string): Promise<string> {
  const templatePath = path.join(homeDir, ".pandoc", "templates", "standalone-tikz.tex");
  if (!(await isFile(templatePath))) {
    throw new Error(
      `TikZ live preview requires the owned template ${templatePath}; ` +
        "create/restore ~/.pandoc/templates/standalone-tikz.tex so packages and user macros have one source of truth.",
    );
  }
  return templatePath;
}

const TEX_INPUT_RE = /\\(?:input|include)\s*\{([^}]+)\}/gu;
const TEX_PACKAGE_RE = /\\(?:usepackage|RequirePackage)(?:\[[^\]]*\])?\s*\{([^}]+)\}/gu;

const QUIVER_SIMPLE_COMMAND_RE =
  /^\\(?:newcommand|renewcommand|providecommand)\*?\s*(?:\{\s*)?\\([A-Za-z@]+)\s*\}?\s*(?:\[(\d+)\])?\s*\{(.*)\}\s*$/u;
const QUIVER_SIMPLE_OPERATOR_RE =
  /^\\DeclareMathOperator(\*?)\s*(?:\{\s*)?\\([A-Za-z@]+)\s*\}?\s*\{(.*)\}\s*$/u;

/** The TeX files below `root`, and one record of the entries of each directory that was read. */
async function localTexFileIndex(
  root: string,
): Promise<{ files: string[]; directories: InputLookup[] }> {
  if (!(await isDirectory(root))) {
    return {
      files: [],
      directories: [{ lookup: "directory", path: root, exists: false, entries: "" }],
    };
  }
  const entries = await readdir(root, { withFileTypes: true });
  const files: string[] = [];
  const directories: InputLookup[] = [
    {
      lookup: "directory",
      path: root,
      exists: true,
      entries: entries.map((entry) => entry.name).join("/"),
    },
  ];
  for (const entry of entries) {
    const absolute = path.join(root, entry.name);
    if (entry.isDirectory()) {
      const inner = await localTexFileIndex(absolute);
      files.push(...inner.files);
      directories.push(...inner.directories);
    } else if (entry.isFile() && /\.(?:tex|sty|cls)$/iu.test(entry.name)) {
      files.push(absolute);
    }
  }
  return { files, directories };
}

async function resolveLocalTexReference(
  reference: string,
  extension: ".tex" | ".sty",
  currentDirectory: string,
  roots: string[],
  index: string[],
): Promise<string[]> {
  const normalized = reference.trim();
  if (normalized === "" || normalized.includes("$")) {
    return [];
  }
  const withExtension = path.extname(normalized) === "" ? `${normalized}${extension}` : normalized;
  const direct: string[] = [];
  for (const directory of [currentDirectory, ...roots]) {
    const candidate = path.resolve(directory, withExtension);
    if (!direct.includes(candidate) && (await isFile(candidate))) {
      direct.push(candidate);
    }
  }
  if (direct.length > 0) {
    return direct;
  }

  const suffix = withExtension.replaceAll("\\", "/").replace(/^\.\//u, "");
  const basename = path.basename(withExtension);
  return index.filter((candidate) => {
    const unix = candidate.replaceAll("\\", "/");
    return unix.endsWith(`/${suffix}`) || path.basename(candidate) === basename;
  });
}

interface TikzTemplateSource {
  filePath: string;
  source: string;
}

/** The template with the local files that it reads. */
export interface TikzTemplateGraph {
  sources: TikzTemplateSource[];
  /** What the graph was read from: while each lookup holds, the graph is this one. */
  lookups: InputLookup[];
}

export async function readTikzTemplateGraph(templatePath: string): Promise<TikzTemplateGraph> {
  const pandocRoot = path.dirname(path.dirname(templatePath));
  const roots = [path.join(pandocRoot, "styles"), path.dirname(templatePath)];
  const indexes = await Promise.all(roots.map(localTexFileIndex));
  const index = indexes.flatMap(({ files }) => files);
  const lookups = indexes.flatMap(({ directories }) => directories);
  const queue = [templatePath];
  const visited = new Set<string>();
  const sources: TikzTemplateSource[] = [];

  while (queue.length > 0) {
    const filePath = queue.shift()!;
    const resolvedFile = path.resolve(filePath);
    if (visited.has(resolvedFile) || !(await isFile(resolvedFile))) {
      continue;
    }
    visited.add(resolvedFile);
    const bytes = await readFile(resolvedFile);
    const source = bytes.toString("utf8");
    sources.push({ filePath: resolvedFile, source });
    lookups.push({
      lookup: "read",
      path: resolvedFile,
      sha1: createHash("sha1").update(bytes).digest("hex"),
    });

    const visible = maskTexComments(source);
    const directory = path.dirname(resolvedFile);
    for (const match of visible.matchAll(TEX_INPUT_RE)) {
      queue.push(...(await resolveLocalTexReference(match[1], ".tex", directory, roots, index)));
    }
    for (const match of visible.matchAll(TEX_PACKAGE_RE)) {
      for (const packageName of match[1]
        .split(",")
        .map((name) => name.trim())
        .filter(Boolean)) {
        queue.push(
          ...(await resolveLocalTexReference(packageName, ".sty", directory, roots, index)),
        );
      }
    }
  }

  return { sources, lookups };
}

/** The digest of the paths and the text of a template graph. */
export function tikzTemplateGraphHash(templatePath: string, graph: TikzTemplateGraph): string {
  const pandocRoot = path.dirname(path.dirname(templatePath));
  const sources = graph.sources
    .map(({ filePath, source }) => ({
      relativePath: path.relative(pandocRoot, filePath).replaceAll(path.sep, "/"),
      source,
    }))
    .sort((a, b) => a.relativePath.localeCompare(b.relativePath));

  const hash = createHash("sha1");
  for (const entry of sources) {
    hash.update(entry.relativePath);
    hash.update("\0");
    hash.update(entry.source);
    hash.update("\0");
  }
  return hash.digest("hex");
}

export async function tikzTemplateCommands(templatePath: string): Promise<string[]> {
  const commands = new Set<string>();
  for (const { source } of (await readTikzTemplateGraph(templatePath)).sources) {
    for (const declaration of texCommandDeclarationEntries(source)) {
      commands.add(declaration.name);
    }
  }

  return [...commands].sort((a, b) => a.localeCompare(b));
}

export interface TikzTemplateCompletion {
  label: string;
  argumentCount?: number;
  declaration?: string;
  sourceFile?: string;
}

export async function tikzTemplateCompletions(
  templatePath: string,
): Promise<TikzTemplateCompletion[]> {
  const completions = new Map<string, TikzTemplateCompletion>();
  for (const { filePath, source } of (await readTikzTemplateGraph(templatePath)).sources) {
    for (const entry of texCommandDeclarationEntries(source)) {
      completions.set(entry.name, {
        label: entry.name,
        argumentCount: entry.argumentCount,
        declaration: entry.declaration === "" ? undefined : entry.declaration,
        sourceFile: filePath,
      });
    }
  }
  return [...completions.values()].sort((a, b) => a.label.localeCompare(b.label));
}

export async function tikzTemplateQuiverMacros(
  templatePath: string,
): Promise<Record<string, string>> {
  const macros: Record<string, string> = {};
  for (const { source } of (await readTikzTemplateGraph(templatePath)).sources) {
    const declarations = texCommandDeclarationEntries(maskTexComments(source));
    for (const declaration of declarations) {
      if (declarations.filter((other) => other.line === declaration.line).length !== 1) continue;
      const line = declaration.declaration;

      const command = QUIVER_SIMPLE_COMMAND_RE.exec(line);
      if (command !== null && declaration.name === "\\" + command[1]) {
        macros[`\\${command[1]}`] = command[3];
        continue;
      }

      const operator = QUIVER_SIMPLE_OPERATOR_RE.exec(line);
      if (operator !== null && declaration.name === "\\" + operator[2]) {
        macros[`\\${operator[2]}`] = `\\operatorname${operator[1]}{${operator[3]}}`;
      }
    }
  }
  return macros;
}

export type TikzCompletionIPCResponse = Awaited<ReturnType<typeof tikzTemplateCompletions>>;

export interface TikzRenderConfig {
  tikzAssetDir: string;
  templatePath: string;
  cacheDir: string;
  figuresSourceDir?: string;
  timeoutMs: number;
  env: NodeJS.ProcessEnv;
}

export function latexBaseFontSizePt(latexSource: string): number {
  const documentClass = /\\documentclass\s*(?:\[([^\]]*)\])?\s*\{[^}]+\}/.exec(latexSource);
  if (documentClass === null) {
    return 10;
  }
  const pointSize = documentClass[1]
    ?.split(",")
    .map((option) => option.trim())
    .find((option) => /^\d+(?:\.\d+)?pt$/.test(option));
  if (pointSize === undefined) {
    return 10;
  }
  const parsed = Number(pointSize.slice(0, -2));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 10;
}

/** The result of a compilation here, with the file of the figure in the cache. */
export type TikzRenderResult =
  (Extract<TikzResult, { ok: true }> & { svgPath: string }) | Extract<TikzResult, { ok: false }>;

export function figuresSourceDir(config: TikzRenderConfig): string {
  return (
    config.figuresSourceDir ??
    config.env.FIGURES_SOURCE_DIR ??
    path.join(path.dirname(path.dirname(config.templatePath)), "figures")
  );
}
