/**
 * Test double of the citation engine: it answers the `get-citation` requests
 * of a window with the renderer that the spec gives, and leaves every other
 * request to the connection of the window.
 */

import { workspaceService } from "@common/modules/workspace-service";
import type { ServiceMessage } from "@dts/workspace-service/contract";
import type { CitationDatabase } from "@dzack/pandoc-editor/references/citation-database";
import { __resetCitationRenderMemoForTests } from "source/common/util/rendered-citations";

export type CitationRenderer = (
  items: CiteItem[],
  composite: boolean,
  database: CitationDatabase,
) => string | undefined;

type CitationPayload = ServiceMessage<"citeproc-provider", "get-citation">["payload"];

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

/**
 * Puts the double before the connection of the window to the workspace
 * service. Gives the function that takes it away.
 */
export function installCitationProvider(): () => void {
  const invoke = workspaceService.invoke;
  const answer = async (
    channel: string,
    message: { command: string; payload?: unknown },
    ...rest: unknown[]
  ): Promise<unknown> => {
    if (channel !== "citeproc-provider" || message.command !== "get-citation") {
      return await Reflect.apply(invoke, workspaceService, [channel, message, ...rest]);
    }
    const { citations, composite, database } = message.payload as CitationPayload;
    return renderer(citations, composite, database);
  };
  workspaceService.invoke = answer as typeof invoke;

  return () => {
    renderCitationsWith(renderCitekeys);
    workspaceService.invoke = invoke;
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
