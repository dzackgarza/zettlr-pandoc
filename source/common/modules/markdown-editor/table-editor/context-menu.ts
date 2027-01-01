import { type EditorView } from "@codemirror/view";
import { editMenuItems, editorCommandMenuItems } from "@common/commands/editing-menu-items";
import { trans } from "@common/i18n-renderer";
import showPopupMenu, { type AnyMenuItem } from "../../window-register/application-menu-helper";
import { copyAsHTML } from "../commands/copy-as-html";
import {
  editorCommandItem,
  registeredCommandItem,
  roleItem,
  viewItem,
} from "../context-menu/menu-accelerator";
import { getTransformSubmenu } from "../context-menu/transform-items";
import { type EditorShortcutName } from "../keymaps/shortcuts";
import { selectAllCommand } from "../keymaps/table-editor";
import { pasteAsPlain } from "../util/paste-as-plain";
import {
  addColAfter,
  addColBefore,
  clearCol,
  deleteCol,
  swapNextCol,
  swapPrevCol,
} from "./commands/columns";
import {
  addRowAfter,
  addRowBefore,
  clearRow,
  deleteRow,
  swapNextRow,
  swapPrevRow,
} from "./commands/rows";
import { clearTable, deleteTable, setAlignment } from "./commands/tables";

export function displayTableContextMenu(
  event: MouseEvent,
  mainView: EditorView,
  subviewOrView: EditorView,
): void {
  const item = (label: string, id: EditorShortcutName) =>
    registeredCommandItem(mainView, label, id);
  const items = editorCommandMenuItems(trans);
  const edit = editMenuItems(trans);

  const template: AnyMenuItem[] = [
    editorCommandItem(subviewOrView, items.bold),
    editorCommandItem(subviewOrView, items.italic),
    { type: "separator" },
    editorCommandItem(subviewOrView, items.link),
    { type: "separator" },
    roleItem(subviewOrView, edit.cut),
    roleItem(subviewOrView, edit.copy),
    viewItem(subviewOrView, edit.copyAsHtml, copyAsHTML),
    roleItem(subviewOrView, edit.paste),
    viewItem(subviewOrView, edit.pasteAsPlain, pasteAsPlain),
    { type: "separator" },
    viewItem(subviewOrView, edit.selectAll, selectAllCommand),
    { type: "separator" },
    getTransformSubmenu(subviewOrView),
    {
      type: "separator",
    },
    {
      type: "submenu",
      label: trans("Row"),
      enabled: true,
      submenu: [
        item(trans("Insert new row above"), "table-add-row-before"),
        item(trans("Insert new row below"), "table-add-row-after"),
        { type: "separator" },
        item(trans("Move row up"), "table-swap-prev-row"),
        item(trans("Move row down"), "table-swap-next-row"),
        { type: "separator" },
        {
          type: "normal",
          label: trans("Clear row"),
          action() {
            clearRow(mainView);
          },
        },
        {
          type: "normal",
          label: trans("Delete row"),
          action() {
            deleteRow(mainView);
          },
        },
      ],
    },
    {
      type: "submenu",
      label: trans("Column"),
      submenu: [
        item(trans("Insert new column left"), "table-add-col-before"),
        item(trans("Insert new column right"), "table-add-col-after"),
        { type: "separator" },
        item(trans("Move column left"), "table-swap-prev-col"),
        item(trans("Move column right"), "table-swap-next-col"),
        { type: "separator" },
        item(trans("Align column text left"), "table-align-col-left"),
        item(trans("Align column text center"), "table-align-col-center"),
        item(trans("Align column text right"), "table-align-col-right"),
        { type: "separator" },
        // {
        //   type: 'normal',
        //   label: trans('Sort column A-Z'),
        //   id: 'sort.col.asc',
        //   enabled: true
        // },
        // {
        //   type: 'normal',
        //   label: trans('Sort column Z-A'),
        //   id: 'sort.col.desc',
        //   enabled: true
        // },
        // { type: 'separator' },
        {
          type: "normal",
          label: trans("Clear column"),
          action() {
            clearCol(mainView);
          },
        },
        {
          type: "normal",
          label: trans("Delete column"),
          action() {
            deleteCol(mainView);
          },
        },
      ],
    },
    {
      type: "submenu",
      label: trans("Table"),
      submenu: [
        {
          type: "normal",
          label: trans("Clear table"),
          action() {
            clearTable(mainView);
          },
        },
        {
          type: "normal",
          label: trans("Delete table"),
          id: "delete.table",
          action() {
            deleteTable(mainView);
          },
        },
      ],
    },
  ];

  const point = { x: event.clientX, y: event.clientY };
  showPopupMenu(point, template);
}
