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

import type { IpcRequestOf, IpcResponseOf } from "@dts/renderer/ipc-bridge";
import type {
  DictionaryProviderBroadcast,
  DictionaryProviderIPCContract,
} from "source/workspace-service/dictionary/ipc-contract";
import type { Stats, StatsProviderIPCContract } from "source/workspace-service/stats/ipc-contract";
import type { TikzFiguresIPCContract } from "source/workspace-service/tikz/ipc-contract";

/** The channels of the requests, with the commands of each one. */
export interface ServiceInvokeContracts {
  "dictionary-provider": DictionaryProviderIPCContract;
  "stats-provider": StatsProviderIPCContract;
  "tikz-figures": TikzFiguresIPCContract;
}

/** The channels of the events, with the arguments of each one. */
export interface ServiceEventContracts {
  "dictionary-provider": [message: DictionaryProviderBroadcast];
  "stats-updated": [stats: Stats];
  /** These figures are not valid any longer: a view that shows one asks again. */
  "tikz-figures-invalidated": [keys: string[]];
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

export type ServiceEvent = keyof ServiceEventContracts;

export type ServiceEventListener<E extends ServiceEvent> = (
  ...args: ServiceEventContracts[E]
) => void;
