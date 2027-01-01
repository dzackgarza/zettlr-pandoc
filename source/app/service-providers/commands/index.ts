import { AsyncLocalStorage } from "node:async_hooks";
import path from "node:path";
import { trans } from "@common/i18n-main";
import type { DocumentExcerpt } from "@common/language-server/document-excerpt";
import { sendIPCMessage } from "@common/util/broadcast-ipc-message";
import enumDictFiles from "@common/util/enum-dict-files";
import enumLangFiles from "@common/util/enum-lang-files";
import type { LinkPreviewResult } from "@common/util/fetch-link-preview";
import { askWorkspaceService } from "@common/workspace-connection/workspace-service-client";
import { COMMAND_FAILED_CHANNEL, type CommandFailedBroadcast } from "@dts/common/command-failure";
import type { DocumentType, EditorEdits, SharedStep } from "@dts/common/documents";
import type { FixAllOutcome, FixAllPlan, FixAllRequest } from "@dts/common/fix-all";
import type { ProjectSettings } from "@dts/common/fsal";
import type { JustfileListing, RunJustRecipeRequest } from "@dts/common/justfile-commands";
import type { PreferenceNavigationTarget } from "@dts/common/preferences";
import type { ApplyProblemFixRequest } from "@dts/common/problems";
import {
  WORKSPACE_EDIT_PROPOSAL_CHANNEL,
  type WorkspaceEditOutcome,
  type WorkspaceEditProposal,
  type WorkspaceEditStepOutcome,
} from "@dts/common/workspace-edit";
import type { CrossReferenceSystem } from "@dzack/pandoc-editor/references/types";
import type { TikzEditOutcome } from "@dzack/pandoc-editor/tikz/types";
import ProviderContract, { type IPCMessage } from "@providers/provider-contract";
import { clipboard, ipcMain, nativeImage, type WebContents } from "electron";
import { type AppServiceContainer } from "source/app/app-service-container";
import { documentCrossReferenceSystem } from "source/app/util/document-cross-references";
import { filePathOfUri } from "source/app/util/file-uri-path";
import { type Answer, type InvokeMessage } from "source/app/util/handle-ipc-channel";
import { discoverJustfileCommands } from "source/app/util/justfile-commands";
import { justRecipeCommand, launchKitty } from "source/app/util/kitty-launch";
import { LinkUpdates } from "source/app/util/link-update";
import { openPath, revealPath } from "source/app/util/open-path";
import type { DocumentCitations } from "source/workspace-service/citations/document-bibliographies-ipc-contract";
import type { LanguageToolIgnoredRuleEntry } from "../config/get-config-template";
import type { RecentFiles } from "../recent-docs";
import AddLanguageToolIgnoreRule from "./add-language-tool-ignore-rule";
import type {
  DirBindQuartoManifestAPI,
  DirBindQuartoManifestOutcome,
} from "./dir-bind-quarto-manifest";
import DirBindQuartoManifest from "./dir-bind-quarto-manifest";
import DirDelete from "./dir-delete";
import DirNew from "./dir-new";
import DirNewProject from "./dir-new-project";
import DirProjectExport from "./dir-project-export";
import DirRemoveProject from "./dir-remove-project";
import DirRename from "./dir-rename";
import DirRescan from "./dir-rescan";
import type { DirSettingsCommandAPI } from "./dir-settings";
import DirSettings from "./dir-settings";
import type { ExportIPCAPI } from "./export";
import Export from "./export";
import { documentFragment, type HtmlFragment } from "./exporter/document-html";
import FetchLinkPreview from "./fetch-link-preview";
import FileDelete from "./file-delete";
import FileDuplicate from "./file-duplicate";
import type {
  FindFileAndReturnMetadataRequest,
  FindFileAndReturnMetadataResult,
} from "./file-find-and-return-meta-data";
import FileFindAndReturnMetaData from "./file-find-and-return-meta-data";
import FileNew from "./file-new";
import FileRename from "./file-rename";
import FixAll from "./fix-all";
import type { ForceOpenAPI } from "./force-open";
import ForceOpen from "./force-open";
import ImportFiles from "./import";
import ImportLangFile from "./import-lang-file";
import IncreasePomodoro from "./increase-pomodoro";
import OpenAttachment from "./open-attachment";
import type { ProgrammaticallyOpenableWindows } from "./open-aux-window";
import OpenAuxWindow from "./open-aux-window";
import Print from "./print";
import QuartoBookEditCommand, { type QuartoBookEditRequest } from "./quarto-book-edit";
import RenameReference from "./rename-reference";
import RenameTag from "./rename-tag";
import RequestMove from "./request-move";
import RootClose from "./root-close";
import RootOpen from "./root-open";
import type { SaveImageFromClipboardAPI } from "./save-image-from-clipboard";
import SaveImageFromClipboard from "./save-image-from-clipboard";
import TikzEdit, { type TikzEditOpenRequest } from "./tikz-edit";
import TutorialOpen from "./tutorial-open";
import UpdateProjectProperties from "./update-project-properties";
import UpdateUserDictionary from "./update-user-dictionary";
import WorkspaceEditCommand from "./workspace-edit";
import WorkspaceSort from "./ws-sort";
import type ZettlrCommand from "./zettlr-command";

export type ApplicationIPCContract = {
  "apply-lint-fix": {
    request: { payload: ApplyProblemFixRequest };
    response: FixAllOutcome;
  };
  "apply-workspace-edit": {
    request: { payload: { id: string } };
    response: boolean;
  };
  "discard-workspace-edit": {
    request: { payload: { id: string } };
    response: undefined;
  };
  "add-language-tool-ignore-rule": {
    request: { payload: LanguageToolIgnoredRuleEntry };
    response: boolean;
  };
  "add-pomodoro": {
    request: { payload?: undefined };
    response: undefined;
  };
  "commit-reference-rename": {
    request: { payload: { id: string; edits: EditorEdits } };
    response: WorkspaceEditOutcome;
  };
  "commit-fix-all": {
    request: { payload: { plan: FixAllPlan } };
    response: FixAllOutcome;
  };
  "dir-bind-quarto-manifest": {
    request: { payload: DirBindQuartoManifestAPI };
    response: DirBindQuartoManifestOutcome;
  };
  "dir-delete": {
    request: { payload: { path: string } };
    response: boolean;
  };
  "dir-new": {
    request: { payload: { path: string; name?: string } };
    response: boolean;
  };
  "dir-new-project": {
    request: { payload: { path: string } };
    response: undefined;
  };
  "dir-project-export": {
    request: { payload: string };
    response: boolean;
  };
  "dir-remove-project": {
    request: { payload: { path: string } };
    response: undefined;
  };
  "dir-rename": {
    request: { payload: { path: string; name: string } };
    response: boolean;
  };
  "rescan-dir": {
    request: { payload: { path: string } };
    response: undefined;
  };
  export: {
    request: { payload: ExportIPCAPI & { edits: EditorEdits[] } };
    response: undefined;
  };
  "fetch-link-preview": {
    request: { payload: string };
    response: LinkPreviewResult | undefined;
  };
  "file-find-and-return-meta-data": {
    request: { payload: FindFileAndReturnMetadataRequest };
    response: FindFileAndReturnMetadataResult;
  };
  "file-delete": {
    request: { payload: { path: string } };
    response: boolean;
  };
  "file-duplicate": {
    request: { payload: { path: string; windowId: string; leafId?: string; name?: string } };
    response: undefined;
  };
  "file-new": {
    request: {
      payload: {
        path?: string;
        name?: string;
        type?: DocumentType;
        windowId?: string;
        leafId?: string;
      };
    };
    response: string | undefined;
  };
  "file-rename": {
    request: { payload: { path: string; name: string } };
    response: undefined;
  };
  "force-open": {
    request: { payload: ForceOpenAPI };
    response: undefined;
  };
  "get-available-dictionaries": {
    request: { payload?: undefined };
    response: string[];
  };
  "get-available-languages": {
    request: { payload?: undefined };
    response: string[];
  };
  /** The HTML of an excerpt of a document, as the HTML export of the document has it. */
  "get-document-html": {
    request: {
      payload: { filePath: string; excerpt: Pick<DocumentExcerpt, "text" | "numbering"> };
    };
    response: HtmlFragment;
  };
  /** What renders the citations of the document at the path. */
  "get-document-citations": {
    request: { payload: string };
    response: DocumentCitations;
  };
  "get-cross-reference-system": {
    request: { payload: string };
    response: CrossReferenceSystem;
  };
  "open-attachment": {
    request: { payload: { citekey: string; filePath: string } };
    response: boolean;
  };
  "copy-img-to-clipboard": {
    request: { payload: string };
    response: void;
  };
  /** Puts a text on the clipboard. */
  "copy-text": {
    request: { payload: string };
    response: void;
  };
  /** Adds the HTML of a text that `copy-text` put on the clipboard, if the text is still there. */
  "add-html-of-copied-text": {
    request: { payload: { html: string; text: string } };
    response: void;
  };
  "open-desktop-path": {
    request: { payload: string };
    response: void;
  };
  "reveal-path": {
    request: { payload: { path: string } | { uri: string } };
    response: void;
  };
  "edit-text-file": {
    request: { payload: string };
    response: string;
  };
  "list-justfile-commands": {
    request: { payload: string[] };
    response: JustfileListing;
  };
  "list-recent-files": {
    request: { payload?: undefined };
    response: RecentFiles;
  };
  "open-aux-window": {
    request: { payload: { window: ProgrammaticallyOpenableWindows; hash?: string } };
    response: boolean;
  };
  "edit-ignore-rules": {
    request: { payload?: undefined };
    response: boolean;
  };
  "open-preferences": {
    request: { payload?: PreferenceNavigationTarget };
    response: boolean;
  };
  "open-project-preferences": {
    request: { payload: string };
    response: undefined;
  };
  "open-stats-window": {
    request: { payload?: undefined };
    response: boolean;
  };
  "open-terminal-here": {
    request: { payload: string };
    response: string;
  };
  "run-just-recipe": {
    request: { payload: RunJustRecipeRequest };
    response: string;
  };
  "open-update-window": {
    request: { payload?: undefined };
    response: undefined;
  };
  "tutorial-open": {
    request: { payload?: undefined };
    response: undefined;
  };
  "import-files": {
    request: { payload?: undefined };
    response: boolean;
  };
  "import-lang-file": {
    request: { payload?: undefined };
    response: boolean;
  };
  "preview-fix-all": {
    request: { payload: FixAllRequest & { edits: EditorEdits[] } };
    response: FixAllPlan;
  };
  print: {
    request: { payload: { filePath: string; edits: EditorEdits[] } };
    response: undefined;
  };
  /** Writes the page that the asking print window shows, and answers its URL. */
  "print-page": {
    request: { payload: string };
    response: string;
  };
  /** Prints the page that the asking print window shows. */
  "print-send": {
    request: { payload?: undefined };
    response: undefined;
  };
  "quarto-book-edit": {
    request: { payload: QuartoBookEditRequest };
    response: ProjectSettings;
  };
  "rename-tag": {
    request: { payload: { oldName: string; newName: string } };
    response: boolean;
  };
  "request-move": {
    request: { payload: { from: string; to: string } };
    response: boolean;
  };
  "root-close": {
    request: { payload: string[] };
    response: boolean;
  };
  "root-open-workspaces": {
    request: { payload?: undefined };
    response: boolean;
  };
  "root-open-files": {
    request: { payload?: undefined };
    response: boolean;
  };
  "roots-add": {
    request: { payload: string[] };
    response: boolean;
  };
  "save-image-from-clipboard": {
    request: { payload: SaveImageFromClipboardAPI };
    response: string | undefined;
  };
  "set-directory-setting": {
    request: { payload: DirSettingsCommandAPI };
    response: boolean;
  };
  "sort-workspaces": {
    request: { payload: string[] };
    response: boolean;
  };
  "tikz-edit-close": {
    request: { payload: string };
    response: undefined;
  };
  "tikz-extract": {
    request: { payload: { docPath: string; source: string } };
    response: string | null;
  };
  /** The path of the file that a figure inputs (`\\input{figure.tikz}`). */
  "tikz-input-file": {
    request: { payload: { docPath: string; input: string } };
    response: string;
  };
  "tikz-edit-open": {
    request: { payload: TikzEditOpenRequest };
    response: TikzEditOutcome;
  };
  "step-workspace-edit": {
    request: { payload: { step: SharedStep; edits?: EditorEdits } };
    response: WorkspaceEditStepOutcome;
  };
  "update-project-properties": {
    request: { payload: { path: string; properties: ProjectSettings } };
    response: undefined;
  };
  "update-user-dictionary": {
    request: { payload: string[] };
    response: void;
  };
};

export type ApplicationIPCAPI = IPCMessage<ApplicationIPCContract>;

export type ApplicationCommand = keyof ApplicationIPCContract;

export type ApplicationPayload<K extends ApplicationCommand> =
  ApplicationIPCContract[K]["request"]["payload"];

const CALLER_SHOWS_FAILURE: ReadonlySet<string> = new Set([
  "fetch-link-preview",
  "file-find-and-return-meta-data",
  "get-document-html",
]);

export type ApplicationResponse<K extends ApplicationCommand> =
  ApplicationIPCContract[K]["response"];

export type ApplicationAnswer<K extends ApplicationCommand> = Answer<ApplicationResponse<K>>;

export type ApplicationHandlers = {
  [K in ApplicationCommand]: (
    payload: ApplicationPayload<K>,
  ) => ApplicationAnswer<K> | Promise<ApplicationAnswer<K>>;
};

export default class CommandProvider extends ProviderContract {
  private readonly _handlers: ApplicationHandlers;
  private readonly _commands: Array<Pick<ZettlrCommand, "shutdown">>;
  private readonly _shownFailures = new WeakSet<Error>();
  /** The window that started a command, and what the author had done until then. */
  private readonly _startedBy = new AsyncLocalStorage<{ window: WebContents; acts: number }>();
  private readonly _proposals = new Map<string, WorkspaceEditProposal>();

  /** The links that follow the moves of files. */
  readonly linkUpdates: LinkUpdates;

  constructor(private readonly _app: AppServiceContainer) {
    super();
    this.linkUpdates = new LinkUpdates(_app);
    const addLanguageToolIgnoreRule = new AddLanguageToolIgnoreRule(_app);
    const dirBindQuartoManifest = new DirBindQuartoManifest(_app);
    const dirDelete = new DirDelete(_app);
    const dirNew = new DirNew(_app);
    const dirNewProject = new DirNewProject(_app);
    const dirProjectExport = new DirProjectExport(_app);
    const dirRemoveProject = new DirRemoveProject(_app);
    const dirRename = new DirRename(_app);
    const dirRescan = new DirRescan(_app);
    const dirSettings = new DirSettings(_app);
    const exporter = new Export(_app);
    const fetchLinkPreview = new FetchLinkPreview(_app);
    const fileDelete = new FileDelete(_app);
    const fileDuplicate = new FileDuplicate(_app);
    const fileFindAndReturnMetaData = new FileFindAndReturnMetaData(_app);
    const fileNew = new FileNew(_app);
    const fileRename = new FileRename(_app);
    const fixAll = new FixAll(_app);
    const forceOpen = new ForceOpen(_app);
    const importFiles = new ImportFiles(_app);
    const importLangFile = new ImportLangFile(_app);
    const increasePomodoro = new IncreasePomodoro(_app);
    const openAttachment = new OpenAttachment(_app);
    const openAuxWindow = new OpenAuxWindow(_app);
    const print = new Print(_app);
    const quartoBookEdit = new QuartoBookEditCommand(_app);
    const renameReference = new RenameReference(_app);
    const renameTag = new RenameTag(_app);
    const requestMove = new RequestMove(_app);
    const rootClose = new RootClose(_app);
    const rootOpen = new RootOpen(_app);
    const saveImageFromClipboard = new SaveImageFromClipboard(_app);
    const tikzEdit = new TikzEdit(_app);
    const tutorialOpen = new TutorialOpen(_app);
    const updateProjectProperties = new UpdateProjectProperties(_app);
    const updateUserDictionary = new UpdateUserDictionary(_app);
    const workspaceEdit = new WorkspaceEditCommand(_app);
    const workspaceSort = new WorkspaceSort(_app);

    this._commands = [
      addLanguageToolIgnoreRule,
      dirBindQuartoManifest,
      dirDelete,
      dirNew,
      dirNewProject,
      dirProjectExport,
      dirRemoveProject,
      dirRename,
      dirRescan,
      dirSettings,
      exporter,
      fetchLinkPreview,
      fileDelete,
      fileDuplicate,
      fileFindAndReturnMetaData,
      fileNew,
      fileRename,
      fixAll,
      forceOpen,
      importFiles,
      importLangFile,
      increasePomodoro,
      openAttachment,
      openAuxWindow,
      print,
      quartoBookEdit,
      renameReference,
      renameTag,
      requestMove,
      rootClose,
      rootOpen,
      saveImageFromClipboard,
      tikzEdit,
      tutorialOpen,
      updateProjectProperties,
      updateUserDictionary,
      workspaceEdit,
      workspaceSort,
    ];

    this._handlers = {
      "add-language-tool-ignore-rule": async (payload) =>
        await addLanguageToolIgnoreRule.run("add-language-tool-ignore-rule", payload),
      "add-pomodoro": async () => {
        await increasePomodoro.run("add-pomodoro", undefined);
      },
      "apply-lint-fix": async (payload) => await fixAll.applyProblemFix(payload),
      "apply-workspace-edit": async ({ id }) => await workspaceEdit.apply(id),
      "commit-fix-all": async ({ plan }) => await fixAll.commit(plan),
      "commit-reference-rename": async (payload) => await renameReference.commit(payload),
      "copy-img-to-clipboard": (uri) => {
        const imagePath = filePathOfUri(uri);
        const image = nativeImage.createFromPath(imagePath);
        if (image.isEmpty()) {
          throw new Error(trans("%s is not an image that can be copied.", imagePath));
        }
        clipboard.writeImage(image);
      },
      "copy-text": (text) => {
        clipboard.writeText(text);
      },
      // A window that writes HTML turns each address in it into one of the
      // window itself, `#fn1` too.
      "add-html-of-copied-text": ({ html, text }) => {
        const isCopied = (content: string): boolean =>
          content.replaceAll("\r\n", "\n") === text.replaceAll("\r\n", "\n");
        // What the author copied meanwhile, here or in another program, stays.
        if (clipboard.readHTML() === "" && isCopied(clipboard.readText())) {
          clipboard.write({ html, text });
        }
      },
      "dir-bind-quarto-manifest": async (payload) =>
        await dirBindQuartoManifest.run("dir-bind-quarto-manifest", payload),
      "dir-delete": async (payload) => await dirDelete.run("dir-delete", payload),
      "dir-new": async (payload) => await dirNew.run("dir-new", payload),
      "dir-new-project": async (payload) => {
        await dirNewProject.run("dir-new-project", payload);
      },
      "dir-project-export": async (payload) =>
        await dirProjectExport.run("dir-project-export", payload),
      "dir-remove-project": async (payload) => {
        await dirRemoveProject.run("dir-remove-project", payload);
      },
      "dir-rename": async (payload) => await dirRename.run("dir-rename", payload),
      "discard-workspace-edit": ({ id }) => {
        workspaceEdit.discard(id);
      },
      "edit-ignore-rules": () => {
        const mainWindow = this._app.windows.getFirstMainWindow();
        if (mainWindow === undefined) {
          throw new Error("The file filter dialog has no main window to open in.");
        }
        mainWindow.show();
        sendIPCMessage(mainWindow.webContents, "shortcut", "edit-ignore-rules");
        return true;
      },
      "edit-text-file": async (filePath) =>
        await launchKitty(path.dirname(filePath), ["nvim", filePath]),
      export: async (payload) => {
        await this._app.documents.takeWindowEdits(payload.edits);
        await exporter.run("export", payload);
      },
      "fetch-link-preview": async (url) => await fetchLinkPreview.run("fetch-link-preview", url),
      "file-delete": async (payload) => await fileDelete.run("file-delete", payload),
      "file-duplicate": async (payload) => {
        await fileDuplicate.run("file-duplicate", payload);
      },
      "file-find-and-return-meta-data": async (payload) =>
        await fileFindAndReturnMetaData.run("file-find-and-return-meta-data", payload),
      "file-new": async (payload) => await fileNew.run("file-new", payload),
      "file-rename": async (payload) => {
        await fileRename.run("file-rename", payload);
      },
      "force-open": async (payload) => {
        await forceOpen.run("force-open", payload);
      },
      "get-available-dictionaries": () => enumDictFiles().map((elem) => elem.tag),
      "get-available-languages": () => enumLangFiles().map((elem) => elem.tag),
      "get-cross-reference-system": async (filePath) =>
        await documentCrossReferenceSystem(this._app.fsal, filePath),
      "get-document-citations": async (filePath) =>
        await this._app.workspaceService.invoke("document-bibliographies", {
          command: "get-citations",
          payload: { documentPath: filePath, text: this._app.documents.unsavedText(filePath) },
        }),
      "get-document-html": async ({ filePath, excerpt }) =>
        await documentFragment(this._app, filePath, excerpt),
      "import-files": async () => await importFiles.run("import-files", undefined),
      "import-lang-file": async () => await importLangFile.run("import-lang-file", undefined),
      "list-justfile-commands": async (repoRoots) => {
        const listing = await discoverJustfileCommands(repoRoots);
        for (const { repoRoot, cause } of listing.notListed) {
          this._app.log.warning(`[Justfile commands] No recipes of ${repoRoot}: ${cause}`);
        }
        return listing;
      },
      "list-recent-files": () => ({
        opened: this._app.recentDocs.get(),
        edited: this._app.recentDocs.getEdited(),
      }),
      "open-attachment": async (payload) => await openAttachment.run("open-attachment", payload),
      "open-aux-window": async (payload) => await openAuxWindow.run("open-aux-window", payload),
      "open-desktop-path": async (filePath) => {
        await openPath(filePath);
      },
      "open-preferences": (target) => {
        this._app.windows.showPreferences(target);
        return true;
      },
      "open-project-preferences": (dirPath) => {
        this._app.windows.showProjectPropertiesWindow(dirPath);
      },
      "open-stats-window": () => {
        this._app.windows.showStatsWindow();
        return true;
      },
      "open-terminal-here": async (directory) => await launchKitty(directory),
      "open-update-window": () => {
        this._app.windows.showUpdateWindow();
      },
      "preview-fix-all": async (payload) => {
        await this._app.documents.takeWindowEdits(payload.edits);
        return await fixAll.preview(payload);
      },
      print: async ({ filePath, edits }) => {
        await this._app.documents.takeWindowEdits(edits);
        await print.run("print", filePath);
      },
      "print-page": async (filePath) => await print.page(filePath, this._printWindow()),
      "print-send": async () => {
        await print.send(this._printWindow());
      },
      "quarto-book-edit": async (payload) => await quartoBookEdit.run("quarto-book-edit", payload),
      "rename-tag": async (payload) => await renameTag.run("rename-tag", payload),
      "request-move": async (payload) => await requestMove.run("request-move", payload),
      "rescan-dir": async (payload) => {
        await dirRescan.run("rescan-dir", payload);
      },
      "reveal-path": async (target) => {
        await revealPath("path" in target ? target.path : filePathOfUri(target.uri));
      },
      "root-close": async (roots) => await rootClose.run("root-close", roots),
      "root-open-files": async () => await rootOpen.run("root-open-files", []),
      "root-open-workspaces": async () => await rootOpen.run("root-open-workspaces", []),
      "roots-add": async (roots) => await rootOpen.run("roots-add", roots),
      "run-just-recipe": async ({ repoRoot, recipe, args }) =>
        await launchKitty(repoRoot, justRecipeCommand(repoRoot, recipe, args)),
      "save-image-from-clipboard": async (payload) =>
        await saveImageFromClipboard.run("save-image-from-clipboard", payload),
      "set-directory-setting": async (payload) =>
        await dirSettings.run("set-directory-setting", payload),
      "sort-workspaces": async (order) => await workspaceSort.run("sort-workspaces", order),
      "tikz-edit-close": (sessionId) => {
        tikzEdit.close(sessionId);
      },
      "tikz-edit-open": async (request) => await tikzEdit.open(request),
      "tikz-extract": async (request) => await tikzEdit.extract(request),
      "tikz-input-file": async ({ docPath, input }) => await tikzEdit.inputFile(input, docPath),
      "tutorial-open": async () => {
        await tutorialOpen.run("tutorial-open", undefined);
      },
      "step-workspace-edit": async (payload) => await workspaceEdit.step(payload),
      "update-project-properties": async (payload) => {
        await updateProjectProperties.run("update-project-properties", payload);
      },
      "update-user-dictionary": async (words) =>
        await updateUserDictionary.run("update-user-dictionary", words),
    };

    ipcMain.handle(
      "application",
      async (event, message: InvokeMessage<"application", ApplicationCommand>) => {
        if (typeof message !== "object" || message === null) {
          throw new Error("The channel application received a message without a command.");
        }
        return await this._startedBy.run(
          { window: event.sender, acts: this._app.windows.authorActs },
          async () => await this.run(message.command, message.payload),
        );
      },
    );
  }

  async run<K extends ApplicationCommand>(
    command: K,
    payload: ApplicationPayload<K>,
  ): Promise<ApplicationAnswer<K>> {
    try {
      if (!Object.hasOwn(this._handlers, command)) {
        throw new Error(`The channel application has no command ${String(command)}.`);
      }
      return await this._handlers[command](payload);
    } catch (err: unknown) {
      const failure = err instanceof Error ? err : new Error(String(err));
      if (!this._shownFailures.has(failure)) {
        this._shownFailures.add(failure);
        this._app.log.error(`[Application] The command ${command} failed: ${failure.message}`, err);
        if (!CALLER_SHOWS_FAILURE.has(command)) {
          this._showFailure({ command, message: failure.message });
        }
      }
      throw failure;
    }
  }

  private _showFailure(failure: CommandFailedBroadcast): void {
    const window = this._startingWindow();
    if (window !== undefined) {
      sendIPCMessage(window, COMMAND_FAILED_CHANNEL, failure);
    }
  }

  private _printWindow(): WebContents {
    const window = this._startedBy.getStore()?.window;
    if (window === undefined) {
      throw new Error("Only a print window has a page to print.");
    }
    return window;
  }

  private _startingWindow(): WebContents | undefined {
    const candidates = [
      this._startedBy.getStore()?.window,
      this._app.windows.getFirstMainWindow()?.webContents,
    ];
    return candidates.find(
      (candidate) => candidate !== undefined && !candidate.isDestroyed() && !candidate.isCrashed(),
    );
  }

  /**
   * Shows the preview of the edit that the author asked for with the command.
   * An author who has done something else since then keeps the keyboard: the
   * edit waits in a message (`offer`).
   */
  propose(proposal: WorkspaceEditProposal): void {
    const window = this._startingWindow();
    if (window === undefined) {
      throw new Error(trans("No window can show the edit: %s", proposal.description));
    }
    const acts = this._startedBy.getStore()?.acts;
    if (acts !== undefined && !this._app.windows.authorActedSince(acts)) {
      this._showProposal(proposal, window);
    } else {
      this.offer(proposal.title, proposal.description, async () => await Promise.resolve(proposal));
    }
  }

  private _showProposal(proposal: WorkspaceEditProposal, window: WebContents): void {
    this._proposals.set(proposal.id, proposal);
    window.once("destroyed", () => this._proposals.delete(proposal.id));
    sendIPCMessage(window, WORKSPACE_EDIT_PROPOSAL_CHANNEL, proposal);
  }

  /**
   * Offers an edit in a message beside the text, with a button that shows the
   * preview.
   *
   * @param   {string}       title        What the edit does
   * @param   {string}       description  Why there is an edit
   * @param   {Function}     edit         Gives the edit when the author wants to
   *                                      see it, if something is left to change
   * @param   {AbortSignal}  withdrawn    Takes the message away
   * @param   {Function}     answered     Runs when the message has its answer
   */
  offer(
    title: string,
    description: string,
    edit: () => Promise<WorkspaceEditProposal | undefined>,
    withdrawn?: AbortSignal,
    answered?: () => void,
  ): void {
    const { windows } = this._app;
    const preview = trans("Show changes");
    void windows
      .showMessage({ kind: "info", title, message: description, actions: [preview] }, withdrawn)
      .then(async (answer) => {
        answered?.();
        if (answer !== preview) {
          return;
        }
        const proposal = await edit();
        const main = windows.getFirstMainWindow();
        if (proposal !== undefined && main !== undefined) {
          this._showProposal(proposal, main.webContents);
        }
      })
      .catch((failure: Error) => windows.showErrorMessage(title, failure.message));
  }

  takeProposal(id: string): WorkspaceEditProposal {
    const proposal = this._proposals.get(id);
    if (proposal === undefined) {
      throw new Error(trans("The edit is no longer available. No file changed."));
    }
    this._proposals.delete(id);
    return proposal;
  }

  async shutdown(): Promise<void> {
    this._app.log.verbose("Command Provider shutting down ...");
    await Promise.all(this._commands.map(async (command) => await command.shutdown()));
  }
}
