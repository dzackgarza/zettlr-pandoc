import type { EditorView } from "@codemirror/view";
import type { RenderingConfiguration } from "./settings";
import { renderingField, renderingUpdateEffect } from "./util/configuration";

export type RenderingMode = RenderingConfiguration["renderingMode"];

export interface ViewModeState {
  renderingMode: RenderingMode;
  dark: boolean;
}

export function setRenderingMode(view: EditorView, renderingMode: RenderingMode): void {
  view.dispatch({
    effects: renderingUpdateEffect.of({ ...view.state.field(renderingField), renderingMode }),
  });
}
