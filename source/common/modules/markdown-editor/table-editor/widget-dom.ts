import { type EditorView } from "@codemirror/view";
import { setSanitizedHTML } from "@dzack/pandoc-editor/util/sanitize-html";
import { addColAfter, addColBefore } from "./commands/columns";
import { addRowAfter, addRowBefore } from "./commands/rows";
import arrowsIcon from "./icons/arrows.svg";
import plusIcon from "./icons/plus.svg";

/**
 * This is the primary class applied to the table editor widget wrappers. This
 * allows easy identification of the rendered table widgets where necessary.
 *
 * @var {string}
 */
export const TABLE_WIDGET_WRAPPER_CLASS = "cm-table-editor-widget-wrapper";

/**
 * Generates an empty table widget element that represents a Markdown table. To
 * fill this element with content, use the updateTable function below.
 *
 * @return  {HTMLTableElement}  The empty table
 */
export function generateEmptyTableWidgetElement(): {
  wrapper: HTMLDivElement;
  table: HTMLTableElement;
} {
  const table = document.createElement("table");
  const wrapper = document.createElement("div");
  wrapper.classList.add(TABLE_WIDGET_WRAPPER_CLASS);
  wrapper.appendChild(table);
  return { table, wrapper };
}

/** The icons of the handles and buttons, each read from its markup once. */
const icons = new Map<string, HTMLElement>();

/**
 * Draws one of the icons. Each column and each row of a table has three of
 * them, so a table copies the icon and does not read its markup each time.
 */
function drawIcon(element: HTMLElement, markup: string): void {
  let icon = icons.get(markup);
  if (icon === undefined) {
    icon = document.createElement("div");
    setSanitizedHTML(icon, markup, "graphic");
    icons.set(markup, icon);
  }
  element.replaceChildren(...icon.cloneNode(true).childNodes);
}

export function tableTR(): HTMLTableRowElement {
  return document.createElement("tr");
}

export function tableTD(): HTMLTableCellElement {
  return document.createElement("td");
}

export function tableTH(): HTMLTableCellElement {
  return document.createElement("th");
}

/**
 * Generates the column modification buttons (add left, add right, and the grab
 * handle).
 *
 * @param   {EditorView}     view  The EditorView to trigger the corresponding
 *                                 commands on.
 *
 * @return  {HTMLElement[]}        The list of handles, need to be attached to
 *                                 the table cell element.
 */
export function generateColumnControls(view: EditorView): HTMLElement[] {
  const grabHandle = document.createElement("div");
  grabHandle.classList.add("grab-handle", "column");
  drawIcon(grabHandle, arrowsIcon);

  const addButtonLeft = document.createElement("div");
  addButtonLeft.classList.add("plus", "left");
  drawIcon(addButtonLeft, plusIcon);
  addButtonLeft.addEventListener("mousedown", (event) => {
    event.preventDefault();
    event.stopPropagation();
    addColBefore(view);
  });

  const addButtonRight = document.createElement("div");
  addButtonRight.classList.add("plus", "right");
  drawIcon(addButtonRight, plusIcon);
  addButtonRight.addEventListener("mousedown", (event) => {
    event.preventDefault();
    event.stopPropagation();
    addColAfter(view);
  });

  return [grabHandle, addButtonLeft, addButtonRight];
}

/**
 * Generates the row modification buttons (add top, add bottom, and the grab
 * handle).
 *
 * @param   {EditorView}     view  The EditorView to trigger the corresponding
 *                                 commands on.
 *
 * @return  {HTMLElement[]}        The list of handles, need to be attached to
 *                                 the table cell element.
 */
export function generateRowControls(view: EditorView): HTMLElement[] {
  const grabHandle = document.createElement("div");
  grabHandle.classList.add("grab-handle", "row");
  drawIcon(grabHandle, arrowsIcon);

  const addButtonTop = document.createElement("div");
  addButtonTop.classList.add("plus", "top");
  drawIcon(addButtonTop, plusIcon);
  addButtonTop.addEventListener("mousedown", (event) => {
    event.preventDefault();
    event.stopPropagation();
    addRowBefore(view);
  });

  const addButtonBottom = document.createElement("div");
  addButtonBottom.classList.add("plus", "bottom");
  drawIcon(addButtonBottom, plusIcon);
  addButtonBottom.addEventListener("mousedown", (event) => {
    event.preventDefault();
    event.stopPropagation();
    addRowAfter(view);
  });

  return [grabHandle, addButtonTop, addButtonBottom];
}
