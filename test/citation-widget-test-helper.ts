/**
 * Test double of the citation provider: it answers the `get-citation` requests
 * of a window with the renderer that the spec gives, and leaves every other
 * request to the bridge that was there before.
 */

import type { CitationDatabase } from "@dzack/pandoc-editor/references/citation-database";
import { __resetCitationRenderMemoForTests } from "source/common/util/rendered-citations";

export type CitationRenderer = (
  items: CiteItem[],
  composite: boolean,
  database: CitationDatabase,
) => string | undefined;

/** A request of a window, as `window.ipc.invoke` gets it. */
export interface CitationProviderRequest {
  command?: string;
  payload?: { database?: CitationDatabase; citations?: CiteItem[]; composite?: boolean };
}

export const renderCitekeys: CitationRenderer = (items) => items.map((item) => item.id).join("; ");

/** Shows what the parser gave each item: its key, its locator and its suffix. */
export const renderCitedParts: CitationRenderer = (items) =>
  items
    .map((item) =>
      [item.id, item.locator, item.suffix?.trimStart()]
        .filter((part) => part !== undefined)
        .join(" "),
    )
    .join("; ");

let renderer: CitationRenderer = renderCitekeys;

/** Gives the double another renderer; a citation drawn before asks again. */
export function renderCitationsWith(next: CitationRenderer): void {
  renderer = next;
  __resetCitationRenderMemoForTests();
}

export function isCitationRequest(channel: string, message?: CitationProviderRequest): boolean {
  return channel === "citeproc-provider" && message?.command === "get-citation";
}

export function answerCitationRequest(message?: CitationProviderRequest): string | undefined {
  const payload = message?.payload;
  if (payload?.database === undefined || payload.citations === undefined) {
    throw new Error("The citation provider double got a request without a database or items");
  }
  return renderer(payload.citations, payload.composite ?? false, payload.database);
}

/** Puts the double before the bridge of the window. Gives the function that takes it away. */
export function installCitationProvider(): () => void {
  const originalIpc = window.ipc;
  const invoke = originalIpc.invoke as (channel: string, message?: unknown) => Promise<unknown>;
  Object.defineProperty(window, "ipc", {
    configurable: true,
    writable: true,
    value: {
      ...originalIpc,
      invoke: async (channel: string, message?: CitationProviderRequest): Promise<unknown> =>
        isCitationRequest(channel, message)
          ? answerCitationRequest(message)
          : await invoke(channel, message),
    },
  });

  return () => {
    renderCitationsWith(renderCitekeys);
    Object.defineProperty(window, "ipc", {
      configurable: true,
      writable: true,
      value: originalIpc,
    });
  };
}

export async function settleCitationWidgets(root: ParentNode = document): Promise<void> {
  for (let attempt = 0; attempt < 20; attempt++) {
    await Promise.resolve();
    if (root.querySelector(".citeproc-pending") === null) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error("Citation widgets did not settle");
}
