/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        TexCompletion
 * CVM-Role:        Model
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The completions of a TeX command that the author types: the
 *                  commands that `tex/unknown-command` of the lint accepts in
 *                  the document. Flowmark gives the commands of each package,
 *                  and the document says which packages it loads and which
 *                  macros it defines (#118).
 *
 * END HEADER
 */

import { texCommandStart } from "@common/language-server/completion-start";
import { pathOfFileUri } from "@common/language-server/file-uri";
import { offsetAt, positionAt } from "@common/language-server/positions";
import { usedSortText } from "@common/language-server/used-first";
import { LATEX_EXT, YAML_EXT } from "@common/util/file-extention-checks";
import { collectTexContext, type TexDocument, texCommandSurface } from "@common/util/tex-context";
import { buildTexCommandAuthority } from "@common/util/texstudio-command-index";
import type { TexCommandVocabulary } from "@dts/common/tex-vocabulary";
import type { WikilinkFormat } from "@dzack/pandoc-editor/markdown-utils/index";
import { hasExt, hasMarkdownExt } from "@dzack/pandoc-editor/util/file-extension";
import {
  type CompletionItem,
  CompletionItemKind,
  type CompletionList,
  type Position,
} from "vscode-languageserver";
import type { TextDocument } from "./text-document";

/** The document as TeX, or null for a file whose TeX nothing reads. */
function texOf(document: TextDocument, linkFormat: WikilinkFormat): TexDocument | null {
  const filePath = pathOfFileUri(document.uri);
  const source = document.text.toString();
  if (hasMarkdownExt(filePath)) {
    return { kind: "markdown", source, metadata: document.metadataBlock(linkFormat) };
  }
  if (hasExt(filePath, LATEX_EXT)) {
    return { kind: "latex", source };
  }
  return hasExt(filePath, YAML_EXT) ? { kind: "yaml", source } : null;
}

function macroItem(command: string): CompletionItem {
  return {
    label: command,
    detail: "[user macro]",
    documentation: `${command}\n\nUser-defined TeX macro of this document.`,
    kind: CompletionItemKind.Function,
    labelDetails: { description: "Macro" },
  };
}

/** @param  {string[]}  packages  The loaded packages that provide the command */
function commandItem(command: string, packages: string[]): CompletionItem {
  return {
    label: command,
    detail: `[${packages.slice(0, 3).join(", ")}]`,
    documentation: `${command}\n\nProvided by active package${packages.length === 1 ? "" : "s"}: ${packages.join(", ")}`,
    kind: CompletionItemKind.Function,
    labelDetails: { description: "LaTeX" },
  };
}

/** How many times the text uses each command, without the one at `place`, which the author types. */
function uses(text: string, place: number): Map<string, number> {
  const counts = new Map<string, number>();
  for (const { 0: command, index } of text.matchAll(/\\[A-Za-z@]+/gu)) {
    if (index !== place) {
      counts.set(command, (counts.get(command) ?? 0) + 1);
    }
  }
  return counts;
}

export class TexCompletion {
  private reading: Promise<TexCommandVocabulary> | undefined;
  private unreadable = false;

  /** @param  {Function}  read  Asks Flowmark for its vocabulary */
  constructor(private readonly read: () => Promise<TexCommandVocabulary>) {}

  /**
   * The vocabulary, which this process reads one time, for the first TeX
   * command that an author types. A failure rejects the requests that waited
   * for it, so the author hears of it once; a later request gets null.
   */
  private async vocabulary(): Promise<TexCommandVocabulary | null> {
    if (this.unreadable) {
      return null;
    }
    this.reading ??= this.read();
    try {
      return await this.reading;
    } catch (failure) {
      this.unreadable = true;
      throw failure;
    }
  }

  /** The commands of the document, or null where its text at this place is no TeX. */
  async at(
    document: TextDocument,
    position: Position,
    linkFormat: WikilinkFormat,
  ): Promise<CompletionList | null> {
    const { text } = document;
    const offset = offsetAt(text, position);
    const line = text.lineAt(offset);
    const start = texCommandStart(line.text.slice(0, offset - line.from));
    if (start === null) {
      return null;
    }
    const from = line.from + start;
    const tex = texOf(document, linkFormat);
    if (tex === null) {
      return null;
    }
    const surface = texCommandSurface(tex);
    if (surface.slice(from, offset) !== tex.source.slice(from, offset)) {
      return null;
    }
    const vocabulary = await this.vocabulary();
    if (vocabulary === null) {
      return null;
    }
    const { roots, userCommands } = collectTexContext(vocabulary.index, tex);
    const used = uses(surface, from);
    const macros = new Set(userCommands);
    const { activePackages, activeCommands, providersByCommand } = buildTexCommandAuthority(
      vocabulary,
      roots,
    );
    return {
      isIncomplete: false,
      itemDefaults: { editRange: { start: positionAt(text, from), end: position } },
      items: [
        ...userCommands.map(macroItem),
        ...[...activeCommands]
          .filter((command) => !macros.has(command))
          .map((command) =>
            commandItem(
              command,
              // An active package declares each active command.
              providersByCommand.get(command)!.filter((name) => activePackages.has(name)),
            ),
          ),
      ].map((item) => ({ ...item, sortText: usedSortText(item.label, used.get(item.label)) })),
    };
  }
}
