/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        DocumentPlaces
 * CVM-Role:        Model
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The place of the author in each document, kept over the life
 *                  of its editors. This is the design of the editor memento of
 *                  VS Code (`EditorMemento`, with `workbench.editor.
 *                  restoreViewState` and `sharedViewState`): the documents used
 *                  last, each with one place per pane. A pane opens a document
 *                  at its own place, or else at the place of the pane that
 *                  showed the document last.
 *
 * END HEADER
 */

import PersistentDataContainer, {
  type StoreWriteFailureHandler,
} from "@common/modules/persistent-data-container";
import type { DocumentLocation } from "@dzack/pandoc-editor/references/types";

/** The number of documents whose places are kept, as in VS Code. */
const LIMIT = 100;

/** The place of a document in one pane. */
interface PanePlace {
  leafId: string;
  location: DocumentLocation;
}

/** The panes of a document, the one that showed it last at the end. */
interface DocumentPlacesEntry {
  path: string;
  places: PanePlace[];
}

export class DocumentPlaces {
  /** The documents by path, the one used last at the end. */
  private entries = new Map<string, PanePlace[]>();
  private readonly container: PersistentDataContainer<DocumentPlacesEntry[]>;

  /**
   * @param {string}                      filePath        The file of the places
   * @param {(leafId: string) => boolean} isOpen          Whether a pane is open in a window
   * @param {StoreWriteFailureHandler}    onWriteFailure  Tells the author of a failed write
   */
  constructor(
    filePath: string,
    private readonly isOpen: (leafId: string) => boolean,
    onWriteFailure: StoreWriteFailureHandler,
  ) {
    this.container = new PersistentDataContainer(filePath, "json", onWriteFailure);
  }

  async boot(): Promise<void> {
    if (!(await this.container.isInitialized())) {
      await this.container.init([]);
    }
    const stored = (await this.container.get()) as DocumentPlacesEntry[];
    this.entries = new Map(stored.map(({ path, places }) => [path, places]));
  }

  async shutdown(): Promise<void> {
    await this.container.shutdown();
  }

  /** The place at which a pane opens a document. */
  get(path: string, leafId: string): DocumentLocation | undefined {
    const places = this.entries.get(path);
    return (places?.find((place) => place.leafId === leafId) ?? places?.at(-1))?.location;
  }

  /** Keeps the place of a document in a pane, and those of the open panes. */
  set(leafId: string, location: DocumentLocation): void {
    const path = location.documentPath;
    const others = (this.entries.get(path) ?? []).filter(
      (place) => place.leafId !== leafId && this.isOpen(place.leafId),
    );
    this.entries.delete(path);
    this.entries.set(path, [...others, { leafId, location }]);
    for (const oldest of this.entries.keys()) {
      if (this.entries.size <= LIMIT) {
        break;
      }
      this.entries.delete(oldest);
    }
    this.store();
  }

  /** The document has another path. */
  move(oldPath: string, newPath: string): void {
    const places = this.entries.get(oldPath);
    if (places === undefined) {
      return;
    }
    this.entries.delete(oldPath);
    this.entries.set(
      newPath,
      places.map(({ leafId, location }) => ({
        leafId,
        location: { ...location, documentPath: newPath },
      })),
    );
    this.store();
  }

  private store(): void {
    this.container.set([...this.entries].map(([path, places]) => ({ path, places })));
  }
}
