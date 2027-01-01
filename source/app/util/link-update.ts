/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        LinkUpdates
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The edit that keeps each link naming the file it named
 *                  before a move or a rename. The author goes on writing after
 *                  the move, so the edit waits in a message. A later move
 *                  before the answer, such as the correction of a mistyped
 *                  name, joins the edit that waits, and the edit applies to
 *                  the text that the documents have when the author opens it.
 *
 * END HEADER
 */

import { ChangeSet, Text } from "@codemirror/state";
import { trans } from "@common/i18n-main";
import { hasErrnoCode } from "@common/util/is-errno-exception";
import { movedPath, type PathMove } from "@common/util/path-move";
import { boundedChangesBetween } from "@common/util/text-changes";
import type { ProposedDocument } from "@dzack/pandoc-editor/references/workspace-edit-preview";
import type CommandProvider from "@providers/commands";
import { readDocumentFile } from "@providers/fsal/util/document-file";
import type WorkspaceServiceProvider from "@providers/workspace-service";
import { type OpenDocumentTexts, unsavedDocumentTexts } from "./unsaved-document-texts";
import { proposalOf } from "./workspace-edit-proposal";

export interface LinkUpdateServices {
  commands: Pick<CommandProvider, "offer">;
  documents: OpenDocumentTexts;
  workspaceService: Pick<WorkspaceServiceProvider, "invoke">;
}

/** A document whose links change: a text of it, and the changes of that text. */
interface LinkedDocument {
  source: string;
  links: ChangeSet;
}

interface WaitingUpdate {
  moves: PathMove[];
  documents: Map<string, LinkedDocument>;
  /** Takes the message away. */
  withdraw: AbortController;
}

function editedText(source: string, changes: ChangeSet): string {
  return changes.apply(Text.of(source.split("\n"))).toString();
}

/** The text of a file; undefined when the author deleted it meanwhile. */
async function textOnDisk(filePath: string): Promise<string | undefined> {
  try {
    return (await readDocumentFile(filePath)).text;
  } catch (failure) {
    if (hasErrnoCode(failure, "ENOENT")) {
      return undefined;
    }
    throw failure;
  }
}

export class LinkUpdates {
  /** The edit that the author has not answered. */
  private _waiting: WaitingUpdate | undefined;

  constructor(private readonly _services: LinkUpdateServices) {}

  /**
   * Asks the workspace service which links `move` breaks. The caller asks
   * before it moves the file, while each link still names what the author
   * wrote. It gives the step to run after the move, which offers the edit.
   * Nothing changes until the author applies it. A failure of the request
   * does not stop the move: the step throws it.
   */
  async of(move: PathMove): Promise<() => Promise<void>> {
    const { documents, workspaceService } = this._services;
    const waiting = this._waiting;
    const [before] = await Promise.allSettled([this._currentDocuments(waiting)]);
    // The links that wait for the author count as changed: they name the file
    // that moves now.
    const unsavedTexts = unsavedDocumentTexts(documents);
    if (before.status === "fulfilled") {
      for (const [documentPath, { source, links }] of before.value) {
        unsavedTexts[documentPath] = editedText(source, links);
      }
    }
    const [retargeted] = await Promise.allSettled([
      workspaceService.invoke("workspace-links", {
        command: "retarget-links",
        payload: { move, unsavedTexts },
      }),
    ]);
    return async () => {
      if (retargeted.status === "rejected") {
        throw retargeted.reason;
      }
      if (before.status === "rejected") {
        throw before.reason;
      }
      const linked = new Map(
        [...before.value].map(([documentPath, document]) => [
          movedPath(documentPath, move),
          document,
        ]),
      );
      for (const { documentPath, source, edits } of retargeted.value) {
        const links = ChangeSet.of(edits, source.length);
        const earlier = linked.get(documentPath);
        linked.set(
          documentPath,
          earlier === undefined
            ? { source, links }
            : { source: earlier.source, links: earlier.links.compose(links) },
        );
      }
      this._offer(waiting, move, linked);
    };
  }

  private _offer(
    waiting: WaitingUpdate | undefined,
    move: PathMove,
    documents: Map<string, LinkedDocument>,
  ): void {
    waiting?.withdraw.abort();
    this._waiting = undefined;
    const changed = [...documents.values()].some(
      ({ source, links }) => editedText(source, links) !== source,
    );
    if (!changed) {
      return;
    }
    const moves = movesAfter(waiting?.moves ?? [], move);
    const update: WaitingUpdate = { moves, documents, withdraw: new AbortController() };
    this._waiting = update;
    const title = trans("Update links");
    const description = [
      ...moves.map(({ from, to }) => trans("%s moved to %s.", from, to)),
      trans("These links follow. No file changes until you apply."),
    ].join("\n");
    this._services.commands.offer(
      title,
      description,
      async () => {
        const current: ProposedDocument[] = [...(await this._currentDocuments(update))].map(
          ([documentPath, { source, links }]) => ({
            documentPath,
            source,
            target: editedText(source, links),
          }),
        );
        return proposalOf(title, description, current);
      },
      update.withdraw.signal,
      () => {
        if (this._waiting === update) {
          this._waiting = undefined;
        }
      },
    );
  }

  /**
   * The documents of an edit that waits, with the text that each has now. A
   * link that the author changed since then stays as the author wrote it.
   */
  private async _currentDocuments(
    waiting: WaitingUpdate | undefined,
  ): Promise<Map<string, LinkedDocument>> {
    const current = await Promise.all(
      [...(waiting?.documents ?? [])].map(
        async ([documentPath, { source, links }]): Promise<Array<[string, LinkedDocument]>> => {
          const text =
            this._services.documents.unsavedText(documentPath) ?? (await textOnDisk(documentPath));
          if (text === undefined) {
            return [];
          }
          if (text === source) {
            return [[documentPath, { source, links }]];
          }
          const typed = boundedChangesBetween(source, text);
          const kept: Array<{ from: number; to: number; insert: Text }> = [];
          links.iterChanges((from, to, _fromB, _toB, insert) => {
            if (typed.touchesRange(from, to) === false) {
              kept.push({ from: typed.mapPos(from, 1), to: typed.mapPos(to, -1), insert });
            }
          }, true);
          return [[documentPath, { source: text, links: ChangeSet.of(kept, text.length) }]];
        },
      ),
    );
    return new Map(current.flat());
  }
}

/** The moves from where each file was at first to where it is after `move`. */
function movesAfter(moves: PathMove[], move: PathMove): PathMove[] {
  const followed = moves.map(({ from, to }) => ({ from, to: movedPath(to, move) }));
  const isSame = moves.some(({ to }) => to === move.from);
  return [...followed, ...(isSame ? [] : [move])].filter(({ from, to }) => from !== to);
}
