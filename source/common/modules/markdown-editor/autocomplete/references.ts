/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Cross-reference Autocomplete
 * CVM-Role:        Autocomplete Plugin
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Completes a cross-reference with the labels of the
 *                  workspace, which the language server knows. A label of a
 *                  document outside the Project of the text stays in the list,
 *                  and the Project decides what its insertion does.
 *
 * END HEADER
 */

import type { EditorView } from "@codemirror/view";
import { trans } from "@common/i18n-renderer";
import { referenceStart } from "@common/language-server/completion-start";
import type { ReferenceCompletionData } from "@common/language-server/reference-completion";
import type { ServerCompletion } from "@common/modules/language-client/completions";
import { LanguageServerEnded } from "@common/modules/language-client/language-server-ended";
import { workspaceService } from "@common/modules/workspace-service";
import { applyAppendPlan } from "@common/pandoc-util/apply-append-plan";
import { reportError } from "@common/util/error-reporting";
import { runRecoverably } from "@common/util/run-recoverably";
import showToast from "@common/util/show-toast";
import type { ProjectSettings } from "@dts/common/fsal";
import {
  appendToastMessage,
  type CompletionInsertionAffordance,
} from "@dzack/pandoc-editor/references/project-reference-status";
import type { AppendAndContinuePlan } from "@dzack/pandoc-editor/references/types";
import { MarkupContent } from "vscode-languageserver-protocol";
import type { EditorRequests } from "../plugins/language-document";
import { requestPandocQuickHelp } from "../plugins/pandoc-quick-help-effect";
import { configField } from "../util/configuration";
import { renderReferenceExcerpt } from "../util/reference-preview";
import { serverCompletion } from "./server-completion";

/** Puts the excerpt of the definition of an item in the panel. */
async function showExcerpt(
  target: HTMLElement,
  { item }: ServerCompletion,
  { documentPath }: ReferenceCompletionData,
  document: EditorRequests,
  zknLinkFormat: "link|title" | "title|link",
): Promise<void> {
  const { documentation } = await document.resolveCompletion(item);
  if (MarkupContent.is(documentation)) {
    renderReferenceExcerpt(target, documentation.value, documentPath, zknLinkFormat);
  }
}

/** The panel beside a selected label: its type and title, its excerpt, and a link to the help. */
function infoPanel(
  option: ServerCompletion,
  data: ReferenceCompletionData,
  document: EditorRequests,
  view: EditorView,
): HTMLElement {
  const panel = window.document.createElement("div");
  panel.className = "zettlr-completion-info reference-completion-info";

  const description = window.document.createElement("div");
  description.textContent = option.detail ?? "";
  panel.appendChild(description);

  const excerpt = window.document.createElement("div");
  excerpt.className = "reference-completion-excerpt";
  excerpt.dataset.referenceExcerpt = "true";
  panel.appendChild(excerpt);
  showExcerpt(excerpt, option, data, document, view.state.field(configField).zknLinkFormat).catch(
    (failure) => {
      if (!(failure instanceof LanguageServerEnded)) {
        reportError(`Could not read the definition of ${option.label}`, failure);
      }
    },
  );

  const link = window.document.createElement("button");
  link.type = "button";
  link.setAttribute("data-open-help", "");
  link.textContent = "Pandoc quick reference…";
  link.style.cssText =
    "margin-top: 6px; padding: 0; color: inherit; background: none; border: none; font: inherit; text-decoration: underline; cursor: pointer";
  link.addEventListener("click", () => {
    requestPandocQuickHelp(view);
  });
  panel.appendChild(link);

  return panel;
}

/** Adds the files of the plan to the Project, and names them in one message. */
async function runAppendAndContinue(plan: AppendAndContinuePlan): Promise<void> {
  const descriptor = await workspaceService.invoke("workspace-index", {
    command: "get-descriptor",
    payload: plan.rootPath,
  });

  if (descriptor.type !== "directory") {
    throw new Error(`Can't update Project ${plan.rootPath}: that path is not an open folder`);
  }

  const settings: ProjectSettings | null = descriptor.settings.project;
  if (settings === null) {
    throw new Error(`Can't update Project ${plan.rootPath}: no Project settings were found`);
  }

  // The dispatcher shows the failure of a command in this window. The caller
  // logs it and stops: no second message, and no message of success.
  const appended = await window.ipc
    .invoke("application", {
      command: "update-project-properties",
      payload: { path: plan.rootPath, properties: applyAppendPlan(settings, plan) },
    })
    .then(
      () => true,
      (failure: Error) => {
        reportError(`Could not add files to the Project ${plan.rootPath}`, failure);
        return false;
      },
    );
  if (!appended) {
    return;
  }

  showToast(appendToastMessage(plan));
}

/**
 * What the choice of a label does. The label replaces the typed text, and the
 * author's brackets stay as they are.
 */
function applyFor(
  insert: ServerCompletion["apply"],
  affordance: CompletionInsertionAffordance,
): ServerCompletion["apply"] {
  switch (affordance.kind) {
    case "disabled-another-project":
      return () => {};
    case "insert-with-append":
      return (view, completion, from, to) => {
        insert(view, completion, from, to);
        void runRecoverably(async () => {
          await runAppendAndContinue(affordance.plan);
        }, trans("Adding files to the Project"));
      };
    default:
      return insert;
  }
}

/** A label in the list. */
export interface ReferenceCompletion extends ServerCompletion {
  referenceAffordance: CompletionInsertionAffordance;
}

/** The answer holds every label, until the label ends. */
export const references = serverCompletion(
  "Ref",
  referenceStart,
  /^[^@\s[\](){}]*$/,
  (option, { view }, document): ReferenceCompletion => {
    const data: ReferenceCompletionData = option.item.data;
    return {
      ...option,
      info: () => (view === undefined ? null : infoPanel(option, data, document, view)),
      apply: applyFor(option.apply, data.affordance),
      referenceAffordance: data.affordance,
    };
  },
);
