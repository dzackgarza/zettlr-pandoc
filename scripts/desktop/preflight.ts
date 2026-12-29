import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { z } from "zod";
import { preflight } from "../../source/app/util/preflight";
import { checkFilter, checkQuickTex, checkSnippets, requireFile } from "./authoring-files";

const settings = z.object({
  agentApi: z.object({ enabled: z.boolean().optional() }).optional(),
  export: z.object({
    filters: z.array(z.string()).optional(),
    cslLibrary: z.string().optional(),
    cslStyle: z.string().optional(),
    htmlTemplate: z.string().optional(),
    latexTemplate: z.string().optional(),
  }).optional(),
  editor: z.object({
    proseCompletionFile: z.string().optional(),
    proseCompletionExtraFiles: z.array(z.string()).optional(),
    quickTexFile: z.string().optional(),
    quickTexPluginDirectory: z.string().optional(),
    snippetsFile: z.string().optional(),
  }).optional(),
});

async function readSettings(file: string) {
  try {
    return settings.parse(JSON.parse(await readFile(file, "utf8")));
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return settings.parse({});
    }
    throw new Error(`${file}: ${error}`);
  }
}

function fail(message: string) {
  console.error(message);
  process.exitCode = 1;
}

async function checkProfile() {
  const argument = process.argv.slice(2).find((value) => value.startsWith("--data-dir="));
  const profile = argument === undefined
    ? path.join(process.env.XDG_CONFIG_HOME || path.join(homedir(), ".config"), "Zettlr-Pandoc")
    : argument.slice("--data-dir=".length).replace(/^"|"$/g, "");
  const file = path.resolve(profile, "config.json");
  const { editor, agentApi, export: exportSettings } = await readSettings(file);
  if (agentApi?.enabled !== false && !process.env.ZETTLR_AGENT_API_TOKEN) {
    fail(`${file}: Agent API enabled without ZETTLR_AGENT_API_TOKEN`);
  }
  await Promise.all([
    ...(exportSettings?.filters ?? []).map((name) =>
      checkFilter(profile, name).catch((error) => fail(`${file}: ${error}`))),
    ...[
      editor?.proseCompletionFile,
      ...(editor?.proseCompletionExtraFiles ?? []),
      exportSettings?.cslLibrary,
      exportSettings?.cslStyle,
      exportSettings?.htmlTemplate,
      exportSettings?.latexTemplate,
    ].filter((resource): resource is string => !!resource?.trim())
      .map((resource) => requireFile(resource.trim()).catch((error) => fail(`${file}: ${error}`))),
    checkQuickTex(editor?.quickTexFile?.trim() ?? "", editor?.quickTexPluginDirectory?.trim() ?? "")
      .catch((error) => fail(`${file}: QuickTeX (editor.quickTexFile, editor.quickTexPluginDirectory): ${error}`)),
    checkSnippets(editor?.snippetsFile?.trim() ?? "")
      .catch((error) => fail(`${file}: editor.snippetsFile: ${error}`)),
  ]);
}

Promise.all([
  preflight((_, message) => console.error(message), (code) => { process.exitCode = code; }, process.env),
  checkProfile(),
]).catch((error) => fail(String(error)));
