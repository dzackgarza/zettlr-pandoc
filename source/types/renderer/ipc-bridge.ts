import type { TikzEditEvent } from "@dzack/pandoc-editor/tikz/types";
import type { IpcEmitter } from "@electron-toolkit/typed-ipc/renderer";
import type {
  MathJaxMacrosIPCResponse,
  TexMacroCommandsIPCResponse,
  TikzCompletionIPCResponse,
} from "source/app/lifecycle";
import type { AppearanceProviderIPCContract } from "source/app/service-providers/appearance/ipc-contract";
import type {
  AssetsProviderBroadcast,
  AssetsProviderIPCContract,
} from "source/app/service-providers/assets";
import type { ApplicationIPCContract } from "source/app/service-providers/commands";
import type {
  PasteImageRetrieveDataIPCResponse,
  PasteModalResult,
} from "source/app/service-providers/commands/save-image-from-clipboard";
import type {
  ConfigProviderBroadcast,
  ConfigProviderIPCContract,
} from "source/app/service-providers/config";
import type {
  OnboardingIPCCloseMessage,
  OnboardingIPCContract,
} from "source/app/service-providers/config/onboarding-window";
import type {
  CSSProviderBroadcast,
  CSSProviderIPCContract,
} from "source/app/service-providers/css/ipc-contract";
import type {
  DocumentAuthorityIPCContract,
  DocumentIpcHandlers,
  DocumentManagerIPCContract,
  DocumentsUpdateBroadcast,
} from "source/app/service-providers/documents";
import type {
  ImageFileChangedBroadcast,
  ImageFilesIPCContract,
} from "source/app/service-providers/image-files/ipc-contract";
import type { LogProviderIPCContract } from "source/app/service-providers/log/ipc-contract";
import type {
  LRTBroadcast,
  LRTIPCContract,
  LRTIPCSyncMessage,
} from "source/app/service-providers/long-running-tasks";
import type {
  MenuProviderIPCContract,
  MenuProviderSendMessage,
} from "source/app/service-providers/menu/ipc-contract";
import type { SearchProviderIPCContract } from "source/app/service-providers/search";
import type {
  TargetProviderBroadcast,
  TargetProviderIPCContract,
} from "source/app/service-providers/targets/ipc-contract";
import type {
  UpdateProviderBroadcast,
  UpdateProviderIPCContract,
} from "source/app/service-providers/updates/ipc-contract";
import type {
  CloseAllIPCContract,
  RequestDirIPCResponse,
  RequestFilesIPCContract,
  WindowControlsBroadcast,
  WindowControlsIPCAPI,
} from "source/app/service-providers/windows";
import type { SplashStepBroadcast } from "source/app/util/splash-screen";
import type { I18nIPCResponse } from "source/common/i18n-main";
import type { IgnoreRuleSources } from "source/common/util/ignore-rules";
import type {
  AUTHOR_MESSAGE_ANSWER_CHANNEL,
  AUTHOR_MESSAGE_CHANNEL,
  AUTHOR_MESSAGE_WITHDRAWN_CHANNEL,
  AUTHOR_MESSAGES_READY_CHANNEL,
  AuthorMessageAnswer,
  AuthorMessageBroadcast,
} from "source/types/common/author-message";
import type {
  COMMAND_FAILED_CHANNEL,
  CommandFailedBroadcast,
} from "source/types/common/command-failure";
import type {
  BACKUP_FAILED_CHANNEL,
  BackupFailedBroadcast,
  COLLABORATION_FILE_UNREADABLE_CHANNEL,
  COLLABORATION_FILE_UNWRITABLE_CHANNEL,
  CollaborationFileUnreadableBroadcast,
  CollaborationFileUnwritableBroadcast,
} from "source/types/common/document-collaboration";
import type {
  FILE_REMOVED_KEPT_CHANNEL,
  FileRemovedKeptBroadcast,
  REMOTE_CHANGE_KEPT_CHANNEL,
  RemoteChangeKeptBroadcast,
  SAVE_REFUSED_CHANNEL,
  SaveRefusedBroadcast,
} from "source/types/common/documents";
import type { EnvironmentInfo } from "source/types/common/environment";
import type { Cloneable } from "source/types/common/ipc";
import type { PreferenceNavigationTarget } from "source/types/common/preferences";
import type { MenuProviderMessage } from "source/types/common/serialized-menu";
import type { InsertTableBroadcast, ShortcutBroadcast } from "source/types/common/shortcut-names";
import type {
  WORKSPACE_EDIT_PROPOSAL_CHANNEL,
  WorkspaceEditProposal,
} from "source/types/common/workspace-edit";

export interface IpcInvokeContracts {
  application: ApplicationIPCContract;
  "documents-provider": DocumentManagerIPCContract;
  "documents-authority": DocumentAuthorityIPCContract;
  "config-provider": ConfigProviderIPCContract;
  "assets-provider": AssetsProviderIPCContract;
  "search-provider": SearchProviderIPCContract;
  "lrt-provider": LRTIPCContract;
  onboarding: OnboardingIPCContract;
  "update-provider": UpdateProviderIPCContract;
  "targets-provider": TargetProviderIPCContract;
  "css-provider": CSSProviderIPCContract;
  "menu-provider": MenuProviderIPCContract;
  "appearance-provider": AppearanceProviderIPCContract;
  "log-provider": LogProviderIPCContract;
  "image-files": ImageFilesIPCContract;
}

export interface IpcFixedChannelContracts {
  "request-files": RequestFilesIPCContract;
  "close-all": CloseAllIPCContract;
}

export interface IpcBareChannelContracts {
  "environment-info": EnvironmentInfo;
  i18n: I18nIPCResponse;
  "mathjax-macros": MathJaxMacrosIPCResponse;
  "tex-macro-commands": TexMacroCommandsIPCResponse;
  "tikz-completion-commands": TikzCompletionIPCResponse;
  "request-dir": RequestDirIPCResponse;
  "paste-image-retrieve-data": PasteImageRetrieveDataIPCResponse;
}

export type IpcRequestOf<E> = E extends { request: infer R } ? R : never;

export type IpcResponseOf<E> = E extends { response: infer R } ? R : never;

export interface IpcInvoke {
  <C extends keyof IpcInvokeContracts, K extends keyof IpcInvokeContracts[C] & string>(
    channel: C,
    message: { command: K } & IpcRequestOf<IpcInvokeContracts[C][K]>,
  ): Promise<IpcResponseOf<IpcInvokeContracts[C][K]>>;
  <C extends keyof IpcFixedChannelContracts>(
    channel: C,
    message: IpcFixedChannelContracts[C]["request"],
  ): Promise<IpcFixedChannelContracts[C]["response"]>;
  <C extends keyof IpcBareChannelContracts>(channel: C): Promise<IpcBareChannelContracts[C]>;
}

export interface IpcBroadcastContracts {
  shortcut: ShortcutBroadcast;
  "insert-table": InsertTableBroadcast;
  /** The window opens this file of File → Recent files. */
  "open-recent-file": [filePath: string];
  /** The answer to an `echo` message of the window (`mainProcessEcho`). */
  echo: [token: number];
  "window-controls": [message: WindowControlsBroadcast];
  "preferences-navigate": [target: PreferenceNavigationTarget];
  "step-update": [step: SplashStepBroadcast];
  [SAVE_REFUSED_CHANNEL]: [message: SaveRefusedBroadcast];
  [REMOTE_CHANGE_KEPT_CHANNEL]: [message: RemoteChangeKeptBroadcast];
  [FILE_REMOVED_KEPT_CHANNEL]: [message: FileRemovedKeptBroadcast];
  [COLLABORATION_FILE_UNREADABLE_CHANNEL]: [message: CollaborationFileUnreadableBroadcast];
  [COLLABORATION_FILE_UNWRITABLE_CHANNEL]: [message: CollaborationFileUnwritableBroadcast];
  [BACKUP_FAILED_CHANNEL]: [message: BackupFailedBroadcast];
  [COMMAND_FAILED_CHANNEL]: [failure: CommandFailedBroadcast];
  [AUTHOR_MESSAGE_CHANNEL]: [message: AuthorMessageBroadcast];
  [AUTHOR_MESSAGE_WITHDRAWN_CHANNEL]: [id: number];
  [WORKSPACE_EDIT_PROPOSAL_CHANNEL]: [proposal: WorkspaceEditProposal];
  "documents-update": [update: DocumentsUpdateBroadcast];
  "config-provider": [message: ConfigProviderBroadcast];
  "reload-editors": [];
  "css-provider": [message: CSSProviderBroadcast];
  "assets-provider": [what: AssetsProviderBroadcast];
  "targets-provider": [what: TargetProviderBroadcast];
  "update-provider": UpdateProviderBroadcast;
  "lrt-provider": [message: LRTBroadcast];
  "menu-provider": [message: MenuProviderMessage];
  "tikz-edit": [event: TikzEditEvent];
  "image-file-changed": [change: ImageFileChangedBroadcast];
}

type CarriedByIpc<T extends { [C in keyof T]: Cloneable<T[C]> }> = T;

export type IpcBroadcastArgs<C extends keyof IpcBroadcastContracts> =
  CarriedByIpc<IpcBroadcastContracts>[C];

export interface IpcOn {
  <C extends keyof IpcBroadcastContracts>(
    channel: C,
    listener: (event: undefined, ...args: IpcBroadcastArgs<C>) => void,
  ): () => void;
}

/**
 * The channels on which a window sends the main process a message and waits
 * for no answer (`window.ipc.send`), with the arguments of the message. The
 * table imports each type from the listener of its channel, which registers
 * through `onSendChannel` or `onceSendChannel`
 * (`source/app/util/handle-ipc-channel.ts`).
 */
export interface IpcSendContracts {
  "window-controls": [message: WindowControlsIPCAPI];
  "menu-provider": [message: MenuProviderSendMessage];
  "lrt-provider": [message: LRTIPCSyncMessage];
  onboarding: [message: OnboardingIPCCloseMessage];
  "paste-image-ready": [result: PasteModalResult];
  /** Asks for the same token on the channel `echo` (`mainProcessEcho`). */
  echo: [token: number];
  /** Asks for a port to the workspace service; the answer has the same nonce. */
  "workspace-service-port": [nonce: string];
  [AUTHOR_MESSAGES_READY_CHANNEL]: [];
  [AUTHOR_MESSAGE_ANSWER_CHANNEL]: [answer: AuthorMessageAnswer];
}

export type IpcSendArgs<C extends keyof IpcSendContracts> = CarriedByIpc<IpcSendContracts>[C];

export interface IpcSend {
  <C extends keyof IpcSendContracts>(channel: C, ...message: IpcSendArgs<C>): void;
}

declare global {
  type ZettlrIpcOn = IpcOn;

  type ZettlrIpcSend = IpcSend;

  type ZettlrIpcInvoke = IpcEmitter<DocumentIpcHandlers>["invoke"] & IpcInvoke;
}
