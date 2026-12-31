/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Themes
 * CVM-Role:        View
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     Zettlr editor themes.
 *
 * END HEADER
 */

import type { Extension } from "@codemirror/state";
import { editorWidth } from "../plugins/editor-width";
import type { EditorSettings } from "../settings";
import { codeTheme } from "./code";
import { darkMode } from "./dark-mode";
import { editorTheme } from "./editor";
import { themeBerlinDark, themeBerlinLight } from "./themes/berlin";
import { themeBielefeldDark, themeBielefeldLight } from "./themes/bielefeld";
import { themeBordeauxDark, themeBordeauxLight } from "./themes/bordeaux";
import { themeFrankfurtDark, themeFrankfurtLight } from "./themes/frankfurt";
import { themeKarlMarxStadtDark, themeKarlMarxStadtLight } from "./themes/karl-marx-stadt";

export { darkMode, useDarkModeEditor } from "./dark-mode";

export const mainThemes: Extension[] = [editorWidth, editorTheme, codeTheme];

export type ThemeName = EditorSettings["display"]["theme"];

export const editorThemes: Record<
  ThemeName,
  { lightThemes: Extension[]; darkThemes: Extension[] }
> = {
  berlin: {
    lightThemes: [mainThemes, themeBerlinLight],
    darkThemes: [mainThemes, themeBerlinDark],
  },
  bielefeld: {
    lightThemes: [mainThemes, themeBielefeldLight],
    darkThemes: [mainThemes, themeBielefeldDark],
  },
  bordeaux: {
    lightThemes: [mainThemes, themeBordeauxLight],
    darkThemes: [mainThemes, themeBordeauxDark],
  },
  frankfurt: {
    lightThemes: [mainThemes, themeFrankfurtLight],
    darkThemes: [mainThemes, themeFrankfurtDark],
  },
  "karl-marx-stadt": {
    lightThemes: [mainThemes, themeKarlMarxStadtLight],
    darkThemes: [mainThemes, themeKarlMarxStadtDark],
  },
};

/** The theme of an editor, with its light and its dark form. */
export function themed(theme: ThemeName, dark: boolean): Extension {
  return darkMode({ darkMode: dark, ...editorThemes[theme] });
}
