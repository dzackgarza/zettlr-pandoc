import { type EditorState, StateEffect, StateField } from "@codemirror/state";
import _ from "underscore";
import {
  defaultEditorSettings,
  type RenderingConfiguration,
  renderingConfiguration,
} from "../settings";
import { revealingSelectionField } from "./revealing-selection";

export const renderingUpdateEffect = StateEffect.define<RenderingConfiguration>();

/** What the renderers of one editor draw. An equal value keeps its object. */
export const renderingField = StateField.define<RenderingConfiguration>({
  create: () => renderingConfiguration(defaultEditorSettings()),
  update(value, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(renderingUpdateEffect) && !_.isEqual(effect.value, value)) {
        value = effect.value;
      }
    }
    return value;
  },
  provide: () => revealingSelectionField,
});

/** The rendering configuration of an editor. An editor without one is an error. */
export function previewConfiguration(state: EditorState): RenderingConfiguration {
  return state.field(renderingField);
}
