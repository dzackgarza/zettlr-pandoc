/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:    Dictionary Provider IPC Contract
 * CVM-Role:    Types
 * Maintainer:  D. Zack Garza
 * License:     GNU GPL v3
 *
 * Description:     The contract of the dictionaries, owned here beside its
 *                  handlers.
 *
 * END HEADER
 */

/**
 * The event 'dictionary-provider'. ServiceEventContracts
 * (source/types/workspace-service/contract.ts) declares it for the channel,
 * so a listener gets this type without an annotation.
 */
export interface DictionaryProviderBroadcast {
  command: "invalidate-dict" | "prose-completions-updated";
}

/**
 * The term commands carry their terms at the message's top level, not in
 * payload. The handler validates the payload at runtime as well, but its
 * renderer-facing contract is a string array; keeping that shape here makes a
 * wrong IPC payload a compile-time error instead of deferring the mistake to
 * the service.
 */
export type DictionaryProviderIPCContract = {
  suggest: {
    request: { terms: string[] };
    response: string[][];
  };
  add: {
    request: { terms: string[] };
    response: boolean[];
  };
  "get-user-dictionary": {
    request: { payload?: undefined };
    response: string[];
  };
  "set-user-dictionary": {
    request: { payload: string[] };
    response: undefined;
  };
  "open-dictionary-folder": {
    request: { payload?: undefined };
    response: void;
  };
  /** Entries of the author's catalogues, and words of the dictionaries of the languages. */
  "get-prose-completions": {
    request: { payload?: undefined };
    response: { authored: string[]; language: string[] };
  };
  "add-prose-completion": {
    request: { payload: { entry: string } };
    response: { added: boolean; filePath: string };
  };
  "open-prose-completion-file": {
    request: { payload?: undefined };
    response: void;
  };
};
