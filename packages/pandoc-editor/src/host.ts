import { type EditorState, Facet } from "@codemirror/state";

export type FailureCause = Error | string;
export type MathMode = "display" | "inline";
export type MenuPosition = { x: number; y: number } | DOMRect;

interface ItemState {
  id?: string;
  enabled?: boolean;
  action?: () => void;
}

export interface NormalItem extends ItemState {
  type: "normal";
  label: string;
  sublabel?: string;
  accelerator?: string;
}

export interface ChoiceItem extends ItemState {
  type: "checkbox" | "radio";
  label: string;
  checked: boolean;
  accelerator?: string;
}

export interface SeparatorItem {
  type: "separator";
}

export interface SubmenuItem {
  type: "submenu";
  id?: string;
  label: string;
  enabled?: boolean;
  submenu: MenuItem[];
}

export type MenuItem = NormalItem | ChoiceItem | SeparatorItem | SubmenuItem;

export interface EditorHost {
  ui: {
    translate(message: string, ...values: (string | number)[]): string;
    notify(message: string, kind: "info" | "error"): void;
    reportError(message: string, cause?: FailureCause): void;
    formatDate(timestamp: number): string;
    readonly platform: "darwin" | "win32" | "linux";
  };
  menus: {
    show(position: MenuPosition, items: MenuItem[]): () => void;
  };
  math: {
    /** The host has this equation at hand, so `render` only copies it. */
    isTypeset(equation: string, mode: MathMode, definitions?: string): boolean;
    /**
     * `definitions` is the TeX of the commands that the equation uses and that
     * the document defines. They hold for this equation alone.
     */
    render(equation: string, element: HTMLElement, mode: MathMode, definitions?: string): void;
    /**
     * Typesets an equation beside the window, and keeps it at hand. The
     * equations of the "page" come before those "ahead" of it. `done` is
     * called when the equation is at hand, or when the host leaves it to
     * `render`. The function that it returns says that nobody waits for the
     * equation any more. The host keeps the `capacity` equations that were
     * typeset or rendered last.
     */
    prepare(
      equation: string,
      mode: MathMode,
      definitions: string,
      urgency: "page" | "ahead",
      done: () => void,
    ): () => void;
    readonly capacity: number;
    /**
     * Short pieces of work that only the first equation needs. The editor does
     * them when it has shown its first page, before the author types one.
     */
    readonly warmUp: ReadonlyArray<() => void>;
    toHTML(equation: string, mode: MathMode, definitions?: string): string;
  };
}

export const editorHost = Facet.define<EditorHost, EditorHost | undefined>({
  combine(hosts) {
    if (hosts.some((host) => host !== hosts[0])) {
      throw new Error("An editor has one host. It was given two different hosts.");
    }
    return hosts[0];
  },
});

export function requireEditorHost(state: EditorState): EditorHost {
  const host = state.facet(editorHost);
  if (host === undefined) {
    throw new Error("The editor requires the services of its host.");
  }
  return host;
}
