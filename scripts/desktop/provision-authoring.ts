import { mkdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import writeFileAtomic from "write-file-atomic";
import { z } from "zod";
import { checkFilter, checkQuickTex, checkSnippets, requireFile } from "./authoring-files";

const home = homedir();
const pandoc = path.join(home, ".pandoc");
const data = process.env.XDG_DATA_HOME || path.join(home, ".local", "share");
const editor = {
  quickTexFile: path.join(pandoc, "snippets", "quicktex_dict.vim"),
  quickTexPluginDirectory: path.join(data, "nvim", "lazy", "quicktex"),
  snippetsFile: path.join(pandoc, "snippets", "snippets.code-snippets"),
  proseCompletionFile: path.join(pandoc, "completions", "prose.txt"),
};
const exportsConfig = {
  cslLibrary: path.join(pandoc, "bib", "references.bib"),
  cslStyle: path.join(pandoc, "csl", "american-mathematical-society-label.csl"),
  htmlTemplate: path.join(pandoc, "templates", "pandoc_preview_template.html"),
  latexTemplate: path.join(pandoc, "templates", "research_draft.tex"),
};
const profile = process.argv[2] ||
  path.join(process.env.XDG_CONFIG_HOME || path.join(home, ".config"), "Zettlr-Pandoc");
const file = path.resolve(profile, "config.json");
const profileSchema = z.looseObject({
  editor: z.looseObject({}).optional(),
  export: z.looseObject({ filters: z.array(z.string()).optional() }).optional(),
});

async function readProfile() {
  try {
    return profileSchema.parse(JSON.parse(await readFile(file, "utf8")));
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return profileSchema.parse({});
    }
    throw error;
  }
}

async function provision() {
  const current = await readProfile();
  const filters = current.export?.filters ?? ["convert_amsthm_envs.lua"];
  await Promise.all([
    ...filters.map((name) => checkFilter(profile, name)),
    checkQuickTex(editor.quickTexFile, editor.quickTexPluginDirectory),
    checkSnippets(editor.snippetsFile),
    requireFile(editor.proseCompletionFile),
    ...Object.values(exportsConfig).map(requireFile),
  ]);
  const updated = {
    ...current,
    editor: { ...current.editor, ...editor },
    export: { ...current.export, ...exportsConfig, filters },
  };
  if (JSON.stringify(updated) !== JSON.stringify(current)) {
    await mkdir(profile, { recursive: true });
    await writeFileAtomic(file, JSON.stringify(updated, null, 2) + "\n");
  }
  console.log(`Authoring paths verified in ${file}`);
}

provision().catch((error) => {
  console.error(`Could not provision ${file}: ${error}`);
  process.exitCode = 1;
});
