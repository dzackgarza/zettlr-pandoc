import { access, constants, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { loadQuickTex, quickTexPluginScript } from "../../source/app/util/load-quicktex";
import {
  isSnippetFileName,
  parseVSCodeSnippetFile,
} from "../../source/common/modules/snippets/vscode-snippet-file";

export async function requireFile(file: string) {
  if (!(await stat(file)).isFile()) {
    throw new Error(`${file} is not a regular file`);
  }
  await access(file, constants.R_OK);
}

export async function checkQuickTex(file: string, plugin: string) {
  if (!file) throw new Error("editor.quickTexFile is required");
  if (!plugin) throw new Error(`${file} requires editor.quickTexPluginDirectory`);
  await requireFile(file);
  await requireFile(quickTexPluginScript(plugin));
  const { prose, math } = await loadQuickTex(path.resolve(file), path.resolve(plugin));
  if (!Object.keys(prose).length && !Object.keys(math).length) {
    throw new Error(`${file} exported no QuickTeX expansions`);
  }
}

export async function checkSnippets(file: string) {
  if (!file) return;
  if (!isSnippetFileName(path.basename(file))) {
    throw new Error(`Expected a .code-snippets file at ${file}`);
  }
  await requireFile(file);
  const { diagnostics } = parseVSCodeSnippetFile(path.basename(file), await readFile(file, "utf8"));
  if (diagnostics.length) {
    throw new Error(`${file}: ${diagnostics.map((item) => item.message).join(", ")}`);
  }
}
