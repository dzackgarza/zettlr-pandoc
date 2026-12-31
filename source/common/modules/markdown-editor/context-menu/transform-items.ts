/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        getTransformMenu
 * CVM-Role:        Utility function
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This function returns a shim submenu with all transformations
 *
 * END HEADER
 */

import { type EditorView } from "@codemirror/view";
import { trans } from "source/common/i18n-renderer";
import { type SubmenuItem } from "../../window-register/application-menu-helper";
import { addSpacesAroundEmdashes } from "../commands/transforms/add-spaces-around-emdashes";
import { curlQuotes } from "../commands/transforms/curl-quotes";
import { doubleQuotesToSingle } from "../commands/transforms/double-quotes-to-single-quotes";
import { italicsToQuotes } from "../commands/transforms/italics-to-quotes";
import { quotesToItalics } from "../commands/transforms/quotes-to-italics";
import { removeLineBreaks } from "../commands/transforms/remove-line-breaks";
import { removeSpacesAroundEmdashes } from "../commands/transforms/remove-spaces-around-emdashes";
import { singleQuotesToDouble } from "../commands/transforms/single-quotes-to-double-quotes";
import { straightenQuotes } from "../commands/transforms/straighten-quotes";
import { stripDuplicateSpaces } from "../commands/transforms/strip-duplicate-spaces";
import { toDoubleQuotes } from "../commands/transforms/to-double-quotes";
import { toSentenceCase } from "../commands/transforms/to-sentence-case";
import { toTitleCase } from "../commands/transforms/to-title-case";
import { zapGremlins } from "../commands/transforms/zap-gremlins";
import { type EditorShortcutName } from "../keymaps/shortcuts";
import { configField } from "../util/configuration";
import { registeredCommandItem } from "./menu-accelerator";

export function getTransformSubmenu(view: EditorView): SubmenuItem {
  const item = (label: string, id: EditorShortcutName) => registeredCommandItem(view, label, id);

  return {
    label: trans("Transform"),
    id: "submenuTransform",
    type: "submenu",
    submenu: [
      item(trans("Zap gremlins"), "tr-zap-gremlins"),
      item(trans("Strip duplicate spaces"), "tr-strip-duplicate-spaces"),
      item(trans("Italics to quotes"), "tr-italics-to-quotes"),
      item(trans("Quotes to italics"), "tr-quotes-to-italics"),
      item(trans("Remove excess line breaks"), "tr-remove-line-breaks"),
      {
        type: "separator",
      },
      item(trans("Straighten quotes"), "tr-straighten-quotes"),
      item(trans("Convert quotes to Magic Quotes"), "tr-quotes-to-magic"),
      item(trans("Ensure double quotes"), "tr-ensure-double-quotes"),
      item(trans("Double quotes to single"), "tr-double-quotes-to-single"),
      item(trans("Single quotes to double"), "tr-single-quotes-to-double"),
      {
        type: "separator",
      },
      item(trans("Emdash — Add spaces around"), "tr-emdash-add-spaces"),
      item(trans("Emdash — Remove spaces around"), "tr-emdash-remove-spaces"),
      {
        type: "separator",
      },
      item(trans("To sentence case"), "tr-sentence-case"),
      item(trans("To title case"), "tr-title-case"),
    ],
  };
}
