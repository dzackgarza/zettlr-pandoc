/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        The messages of the workspace service
 * CVM-Role:        Types
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The requests that the workspace service answers and the
 *                  events that it sends (source/workspace-service), for each
 *                  window and for the main process. A provider declares its
 *                  contract beside its handlers; the tables here put the
 *                  contracts on their channels, as
 *                  source/types/renderer/ipc-bridge.ts does for the main
 *                  process.
 *
 * END HEADER
 */

import type { IgnoreRuleSources } from "@common/util/ignore-rules";
import type { FSALEventPayload } from "@dts/common/fsal";
import type { IpcRequestOf, IpcResponseOf } from "@dts/renderer/ipc-bridge";
import type { CitationResourceProblem } from "@dzack/pandoc-editor/references/citation-database";
import type { DocumentBibliographiesIPCContract } from "source/workspace-service/citations/document-bibliographies-ipc-contract";
import type { CitationsIPCContract } from "source/workspace-service/citations/ipc-contract";
import type {
  DictionaryProviderBroadcast,
  DictionaryProviderIPCContract,
} from "source/workspace-service/dictionary/ipc-contract";
import type { DocumentLintIPCContract } from "source/workspace-service/document-lint/ipc-contract";
import type { WorkspaceLinksIPCContract } from "source/workspace-service/links/ipc-contract";
import type { WorkspaceReferencesIPCContract } from "source/workspace-service/references/ipc-contract";
import type { SearchIPCContract } from "source/workspace-service/search/ipc-contract";
import type { Stats, StatsProviderIPCContract } from "source/workspace-service/stats/ipc-contract";
import type {
  ColoredTag,
  WorkspaceTagsIPCContract,
} from "source/workspace-service/tags/ipc-contract";
import type { TikzFiguresIPCContract } from "source/workspace-service/tikz/ipc-contract";
import type { WorkspaceIndexIPCContract } from "source/workspace-service/workspace-index/ipc-contract";

/** The channels of the requests, with the commands of each one. */
export interface ServiceInvokeContracts {
  "citeproc-provider": CitationsIPCContract;
  "dictionary-provider": DictionaryProviderIPCContract;
  "document-lint": DocumentLintIPCContract;
  "document-bibliographies": DocumentBibliographiesIPCContract;
  search: SearchIPCContract;
  "stats-provider": StatsProviderIPCContract;
  "tikz-figures": TikzFiguresIPCContract;
  "workspace-index": WorkspaceIndexIPCContract;
  "workspace-links": WorkspaceLinksIPCContract;
  "workspace-references": WorkspaceReferencesIPCContract;
  "workspace-tags": WorkspaceTagsIPCContract;
}

/** The channels of the events, with the arguments of each one. */
export interface ServiceEventContracts {
  /** The items of a citation database changed, or the style: no earlier rendering stands. */
  "citeproc-database-updated": [database: string];
  /** The files that the citation engine needs and that did not load. */
  "citeproc-problems": [problems: CitationResourceProblem[]];
  "dictionary-provider": [message: DictionaryProviderBroadcast];
  /**
   * The results that editors show of these documents are outdated: ask again.
   * Null after the author retried what failed: each editor asks again.
   */
  "document-lint-refresh": [paths: string[] | null];
  "stats-updated": [stats: Stats];
  /** These figures are not valid any longer: a view that shows one asks again. */
  "tikz-figures-invalidated": [keys: string[]];
  /** Changes of the listed paths, in the order they happened. */
  "fsal-events": [events: FSALEventPayload[]];
  /** An index of the open roots ended, and every request answers with its result. */
  "workspace-indexed": [];
  /** A document has other links, or its links can name other documents. */
  "workspace-links-changed": [];
  /** A document has other tags. */
  "workspace-tags-changed": [];
  /** The author gave tags other colours or descriptions. */
  "colored-tags-updated": [tags: ColoredTag[]];
  /** The ignore rules changed. */
  "fsal-ignore-rules": [sources: IgnoreRuleSources];
}

export type ServiceChannel = keyof ServiceInvokeContracts;

export type ServiceCommand<C extends ServiceChannel> = keyof ServiceInvokeContracts[C] & string;

/** The message of one command: the command and the fields of its request. */
export type ServiceMessage<C extends ServiceChannel, K extends ServiceCommand<C>> = {
  command: K;
} & IpcRequestOf<ServiceInvokeContracts[C][K]>;

export type ServiceResponse<C extends ServiceChannel, K extends ServiceCommand<C>> = IpcResponseOf<
  ServiceInvokeContracts[C][K]
>;

/**
 * What the service sends to the one who asked, before the answer. Only a
 * command whose contract has `progress` sends any.
 */
export type ServiceProgress<
  C extends ServiceChannel,
  K extends ServiceCommand<C>,
> = ServiceInvokeContracts[C][K] extends { progress: infer P } ? P : never;

export type ServiceEvent = keyof ServiceEventContracts;

export type ServiceEventListener<E extends ServiceEvent> = (
  ...args: ServiceEventContracts[E]
) => void;
