import { Compartment, EditorState, type Extension } from "@codemirror/state";
import type { RenderingConfiguration } from "../settings";
import { renderingUpdateEffect } from "../util/configuration";
import { renderBlockquotes } from "./render-blockquotes";
import { renderCode } from "./render-code";
import { renderEmphasis } from "./render-emphasis";
import { renderHeadings } from "./render-headings";
import { renderHorizontalRules } from "./render-hr";
import { renderLinks } from "./render-links";
import { renderMath } from "./render-math";
import { renderRawTex } from "./render-raw-tex";
import { renderTasks } from "./render-tasks";

export type RendererSet = (configuration: RenderingConfiguration) => Extension[];

/** The renderers of the package that a configuration switches on. */
export const markdownRenderers: RendererSet = (configuration) => {
  if (configuration.renderingMode === "raw") {
    return [renderCode];
  }
  return [
    renderCode,
    ...(configuration.renderLinks ? [renderLinks] : []),
    ...(configuration.renderTasks ? [renderTasks] : []),
    ...(configuration.renderHeadings ? [renderHeadings] : []),
    ...(configuration.renderEmphasis ? [renderEmphasis, renderBlockquotes] : []),
    ...(configuration.renderHorizontalRules ? [renderHorizontalRules] : []),
    ...(configuration.renderMath ? [renderMath, renderRawTex] : []),
  ];
};

const rendererCompartment = new Compartment();

/** The renderers of an editor. A change of its rendering configuration switches them. */
export function switchedRenderers(
  initial: RenderingConfiguration,
  rendererSet: RendererSet,
): Extension {
  return [
    EditorState.transactionExtender.of((transaction) => {
      for (const effect of transaction.effects) {
        if (!effect.is(renderingUpdateEffect)) {
          continue;
        }
        // A reconfiguration makes the view draw its content again, so only a
        // changed set of renderers causes one.
        const current = rendererCompartment.get(transaction.startState) as Extension[] | undefined;
        const next = rendererSet(effect.value);
        const same =
          current !== undefined &&
          next.length === current.length &&
          next.every((renderer, i) => renderer === current[i]);
        return same ? null : { effects: rendererCompartment.reconfigure(next) };
      }
      return null;
    }),
    rendererCompartment.of(rendererSet(initial)),
  ];
}
