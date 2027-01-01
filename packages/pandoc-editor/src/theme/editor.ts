/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Editor Themes
 * CVM-Role:        View
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     Base editor theme.
 *
 * END HEADER
 */

import { EditorView } from "@codemirror/view";

// To add new variables:
//
// 1. Add the variable and type to `ThemeVars`
// 2. Set a default value in `defaultVarsLight` and `defaultVarsDark`
// 3. Apply the styling to each desired element in `editorTheme`
// 4. Optionally, override styling in the various `themes/*.ts` files
//
// To rename existing variables:
//
// 1. Change the name in `ThemeVars`
// 2. update `defaultVarsLight`, `defaultVarsDark` and any `themes/*.ts` files with the new name.
// 3. Update the name in `editorTheme`.
//    - This will not get flagged by intellisense,
//      so it requires a manual find-and-replace

export interface ThemeVars {
  [selector: string]: string | number; // necessary to match the type of StyleSpec
  /** CSS `<color>` value */
  "--zettlr-editor-primary-color": string;
  /** CSS `<color>` value */
  "--zettlr-editor-secondary-color": string;
  /** CSS `<color>` value */
  "--zettlr-editor-scroller-color": string;
  /** CSS `<color>` value */
  "--zettlr-editor-scroller-bg": string;
  /** CSS `<color>` value */
  "--zettlr-editor-selection-color": string;
  /** CSS `<color>` value */
  "--zettlr-editor-highlight-color": string;
  /** CSS `font-family` value */
  "--zettlr-editor-font": string;
  /** CSS `font-family` value */
  "--zettlr-editor-code-font": string;
  /** CSS `font-size` value */
  "--zettlr-editor-font-size": string;
  /** CSS `line-height` value */
  "--zettlr-editor-line-height": string;
  /** CSS `font-weight` or `font-style` value */
  "--zettlr-editor-code-style": string;
  /** CSS `font-style` value */
  "--zettlr-editor-emphasis-style": string;
  /** CSS `font-weight` value */
  "--zettlr-editor-strong-style": string;
  /** CSS `font-weight` or `font-style` value */
  "--zettlr-editor-header-style": string;
  /** CSS `<color>` value */
  "--zettlr-editor-citation-color": string;
  /** CSS `<color>` value */
  "--zettlr-editor-code-color": string;
  /** CSS `<color>` value */
  "--zettlr-editor-code-bg": string;
  /** CSS `<color>` value */
  "--zettlr-editor-escape-color": string;
  /** CSS `<color>` value */
  "--zettlr-editor-accent-color": string;
  /** CSS `<color>` value */
  "--zettlr-editor-accent-bg": string;
  /** CSS `font-size` value */
  "--zettlr-editor-header-1-size": string;
  /** CSS `font-size` value */
  "--zettlr-editor-header-2-size": string;
  /** CSS `font-size` value */
  "--zettlr-editor-header-3-size": string;
  /** CSS `font-size` value */
  "--zettlr-editor-header-4-size": string;
  /** CSS `font-size` value */
  "--zettlr-editor-header-5-size": string;
  /** CSS `font-size` value */
  "--zettlr-editor-header-6-size": string;
  /** CSS `<color>` value */
  "--zettlr-editor-error-color": string;
  /** CSS `<color>` values for semantic Pandoc fenced-div accents */
  "--zettlr-editor-pandoc-div-generic": string;
  "--zettlr-editor-pandoc-div-result": string;
  "--zettlr-editor-pandoc-div-definition": string;
  "--zettlr-editor-pandoc-div-explanation": string;
  "--zettlr-editor-pandoc-div-task": string;
  "--zettlr-editor-pandoc-div-warning": string;
  "--zettlr-editor-pandoc-div-proof": string;
  "--zettlr-editor-pandoc-div-float": string;
  /** CSS `<color>` values for the review-diff attention layer */
  "--zettlr-editor-review-region-bg": string;
  "--zettlr-editor-review-region-accent": string;
  "--zettlr-editor-review-insert-mark-bg": string;
  "--zettlr-editor-review-delete-bg": string;
  "--zettlr-editor-review-delete-accent": string;
  /** CSS `<color>` values for the text-annotations locator layer (M5) */
  "--zettlr-editor-annotation-mark-bg": string;
  "--zettlr-editor-annotation-mark-active-bg": string;
  "--zettlr-editor-annotation-mark-resolved-bg": string;
  "--zettlr-editor-annotation-marker-bg": string;
  "--zettlr-editor-annotation-marker-fg": string;
  "--zettlr-editor-annotation-marker-active-bg": string;
  "--zettlr-editor-annotation-marker-resolved-bg": string;
  "--zettlr-editor-annotation-marker-resolved-fg": string;
  "--zettlr-editor-annotation-marker-orphaned-fg": string;
  "--zettlr-editor-annotation-draft-border": string;
  "--zettlr-editor-annotation-line-active-bg": string;
  /** CSS `opacity` value */
  "--zettlr-editor-opacity": string | number;
  /** CSS `text-decoration` value */
  "--zettlr-editor-line-decoration": string;
}

const primaryColor = "#1cb27e";
const secondaryColor = primaryColor;

const scrollerColor = "var(--grey-5)";
const scrollerColorDark = "var(--grey-0)";

const scrollerBackground = "#ffffff";
const scrollerBackgroundDark = "#2b2b2c";

const selectionLight = "#b0c6accc";
const selectionDark = "#5aaa50cc";

const highlightLight = "#ffff0080";
const highlightDark = "#ffff0060";

const fontFamily =
  '-apple-system, BlinkMacSystemFont, "Avenir Next", Avenir, "Helvetica Neue", Helvetica, Ubuntu, Roboto, Noto, "Segoe UI", Arial, sans-serif';
const fontSize = "1em";
const lineHeight = "1.4";

const codeFont = "Inconsolata, monospace";
const codeStyle = "normal";

const emphasisStyle = "italic";
const strongStyle = "bold";
const headerStyle = "bold";

// Rendered citations read as hyperref-style links, the way they look in a
// typeset preprint: coloured text in the body font, no box around them.
const citationColor = "var(--blue-0)";
const citationColorDark = "color-mix(in srgb, var(--blue-0) 45%, white)";

const codeColor = "var(--grey-4)";
const codeColorDark = "var(--grey-2)";

// Translucent, so that the selection below the text shows through.
const codeBackground = "rgb(0 0 0 / 6%)";
const codeBackgroundDark = "rgb(28 28 74 / 20%)";

const escapeColor = "var(--grey-2)";
const escapeColorDark = "var(--grey-4)";

const accentColor = "var(--grey-0)";
const accentColorDark = "var(--grey-2)";

const accentBackground = "var(--grey-2)";
const accentBackgroundDark = "var(--grey-4)";

// A heading follows the width of the editor (`--editor-width`, plugins/
// editor-width.ts): each size is whole from about 550 px and goes down to its
// minimum in a narrow pane, where a word of a heading of the whole size is
// wider than the text column.
const headerSize1 = "clamp(1.25em, 0.75em + 0.04 * var(--editor-width), 2em)";
const headerSize2 = "clamp(1.2em, 0.7em + 0.036 * var(--editor-width), 1.8em)";
const headerSize3 = "clamp(1.15em, 0.65em + 0.03 * var(--editor-width), 1.5em)";
const headerSize4 = "clamp(1.1em, 0.6em + 0.026 * var(--editor-width), 1.3em)";
const headerSize5 = "1em";
const headerSize6 = "1em";

const errorColor = "var(--red-2)";

// Structure layer: muted tints in hue bands (slate/purple/blue/cyan/indigo/
// magenta) that never collide with the review attention layer (green/red/amber)
const pandocDivLight = {
  generic: "#566170",
  result: "#74417d",
  definition: "#23638f",
  explanation: "#1c6b7d",
  task: "#4f4b9e",
  warning: "#9c2b63",
  proof: "#566170",
  float: "#566170",
};

const pandocDivDark = {
  generic: "#c3cad4",
  result: "#d7a7df",
  definition: "#86c5f4",
  explanation: "#7fd4e0",
  task: "#a9a3ef",
  warning: "#f48fb8",
  proof: "#c3cad4",
  float: "#c3cad4",
};

// Attention layer: saturated review-diff marks that must dominate visually.
// The region wash is NEUTRAL by design: a suggestion carries no valence until
// adjudicated — only the additions are green and only the removals red.
const reviewLight = {
  // Warm taupe, audited: >=6 dE2000 from every env surface both ways (the
  // cool grays sit sub-JND from the slate/blue/cyan surfaces in light mode).
  regionBg: "rgba(94, 83, 75, 0.22)",
  regionAccent: "#6b5c52",
  insertMarkBg: "rgba(26, 178, 74, 0.45)",
  deleteBg: "rgba(207, 34, 46, 0.30)",
  deleteAccent: "#cf222e",
};

const reviewDark = {
  regionBg: "rgba(200, 187, 178, 0.20)",
  regionAccent: "#d0c3ba",
  insertMarkBg: "rgba(63, 185, 80, 0.48)",
  deleteBg: "rgba(248, 81, 73, 0.38)",
  deleteAccent: "#f85149",
};

// Locator layer (M5): a golden-amber hue that does not collide with the
// review attention layer (green/red/amber-note) or the pandoc-div structure
// layer (slate/purple/blue/cyan/indigo/magenta). Owner comments, not diff
// valence, so it stays warm and neutral rather than signalling accept/reject.
const annotationLight = {
  markBg: "rgba(191, 143, 0, 0.22)",
  markActiveBg: "rgba(191, 143, 0, 0.40)",
  markResolvedBg: "rgba(191, 143, 0, 0.10)",
  markerBg: "#8a6600",
  markerFg: "#fffaf0",
  markerActiveBg: "#5c4400",
  markerResolvedBg: "rgba(128, 128, 128, 0.35)",
  markerResolvedFg: "var(--zettlr-editor-scroller-color)",
  markerOrphanedFg: "#9a5b00",
  draftBorder: "#8a6600",
  lineActiveBg: "rgba(191, 143, 0, 0.10)",
};

const annotationDark = {
  markBg: "rgba(230, 179, 51, 0.22)",
  markActiveBg: "rgba(230, 179, 51, 0.42)",
  markResolvedBg: "rgba(230, 179, 51, 0.10)",
  markerBg: "#e6b333",
  markerFg: "#2b2200",
  markerActiveBg: "#ffd166",
  markerResolvedBg: "rgba(200, 200, 200, 0.25)",
  markerResolvedFg: "var(--zettlr-editor-scroller-color)",
  markerOrphanedFg: "#f0a93c",
  draftBorder: "#e6b333",
  lineActiveBg: "rgba(230, 179, 51, 0.12)",
};

const opacity = 0.65;

const linkDecoration = "none";

export const defaultVarsLight: ThemeVars = {
  "--zettlr-editor-primary-color": primaryColor,
  "--zettlr-editor-secondary-color": secondaryColor,
  "--zettlr-editor-scroller-color": scrollerColor,
  "--zettlr-editor-scroller-bg": scrollerBackground,
  "--zettlr-editor-selection-color": selectionLight,
  "--zettlr-editor-highlight-color": highlightLight,
  "--zettlr-editor-font": fontFamily,
  "--zettlr-editor-font-size": fontSize,
  "--zettlr-editor-line-height": lineHeight,
  "--zettlr-editor-code-font": codeFont,
  "--zettlr-editor-code-style": codeStyle,
  "--zettlr-editor-emphasis-style": emphasisStyle,
  "--zettlr-editor-strong-style": strongStyle,
  "--zettlr-editor-header-style": headerStyle,
  "--zettlr-editor-citation-color": citationColor,
  "--zettlr-editor-code-color": codeColor,
  "--zettlr-editor-code-bg": codeBackground,
  "--zettlr-editor-escape-color": escapeColor,
  "--zettlr-editor-accent-color": accentColor,
  "--zettlr-editor-accent-bg": accentBackground,
  "--zettlr-editor-header-1-size": headerSize1,
  "--zettlr-editor-header-2-size": headerSize2,
  "--zettlr-editor-header-3-size": headerSize3,
  "--zettlr-editor-header-4-size": headerSize4,
  "--zettlr-editor-header-5-size": headerSize5,
  "--zettlr-editor-header-6-size": headerSize6,
  "--zettlr-editor-error-color": errorColor,
  "--zettlr-editor-pandoc-div-generic": pandocDivLight.generic,
  "--zettlr-editor-pandoc-div-result": pandocDivLight.result,
  "--zettlr-editor-pandoc-div-definition": pandocDivLight.definition,
  "--zettlr-editor-pandoc-div-explanation": pandocDivLight.explanation,
  "--zettlr-editor-pandoc-div-task": pandocDivLight.task,
  "--zettlr-editor-pandoc-div-warning": pandocDivLight.warning,
  "--zettlr-editor-pandoc-div-proof": pandocDivLight.proof,
  "--zettlr-editor-pandoc-div-float": pandocDivLight.float,
  "--zettlr-editor-review-region-bg": reviewLight.regionBg,
  "--zettlr-editor-review-region-accent": reviewLight.regionAccent,
  "--zettlr-editor-review-insert-mark-bg": reviewLight.insertMarkBg,
  "--zettlr-editor-review-delete-bg": reviewLight.deleteBg,
  "--zettlr-editor-review-delete-accent": reviewLight.deleteAccent,
  "--zettlr-editor-annotation-mark-bg": annotationLight.markBg,
  "--zettlr-editor-annotation-mark-active-bg": annotationLight.markActiveBg,
  "--zettlr-editor-annotation-mark-resolved-bg": annotationLight.markResolvedBg,
  "--zettlr-editor-annotation-marker-bg": annotationLight.markerBg,
  "--zettlr-editor-annotation-marker-fg": annotationLight.markerFg,
  "--zettlr-editor-annotation-marker-active-bg": annotationLight.markerActiveBg,
  "--zettlr-editor-annotation-marker-resolved-bg": annotationLight.markerResolvedBg,
  "--zettlr-editor-annotation-marker-resolved-fg": annotationLight.markerResolvedFg,
  "--zettlr-editor-annotation-marker-orphaned-fg": annotationLight.markerOrphanedFg,
  "--zettlr-editor-annotation-draft-border": annotationLight.draftBorder,
  "--zettlr-editor-annotation-line-active-bg": annotationLight.lineActiveBg,
  "--zettlr-editor-opacity": opacity,
  "--zettlr-editor-line-decoration": linkDecoration,
};

export const defaultVarsDark: ThemeVars = {
  "--zettlr-editor-primary-color": primaryColor,
  "--zettlr-editor-secondary-color": secondaryColor,
  "--zettlr-editor-scroller-color": scrollerColorDark,
  "--zettlr-editor-scroller-bg": scrollerBackgroundDark,
  "--zettlr-editor-selection-color": selectionDark,
  "--zettlr-editor-highlight-color": highlightDark,
  "--zettlr-editor-font": fontFamily,
  "--zettlr-editor-font-size": fontSize,
  "--zettlr-editor-line-height": lineHeight,
  "--zettlr-editor-code-font": codeFont,
  "--zettlr-editor-code-style": codeStyle,
  "--zettlr-editor-emphasis-style": emphasisStyle,
  "--zettlr-editor-strong-style": strongStyle,
  "--zettlr-editor-header-style": headerStyle,
  "--zettlr-editor-citation-color": citationColorDark,
  "--zettlr-editor-code-color": codeColorDark,
  "--zettlr-editor-code-bg": codeBackgroundDark,
  "--zettlr-editor-escape-color": escapeColorDark,
  "--zettlr-editor-accent-color": accentColorDark,
  "--zettlr-editor-accent-bg": accentBackgroundDark,
  "--zettlr-editor-header-1-size": headerSize1,
  "--zettlr-editor-header-2-size": headerSize2,
  "--zettlr-editor-header-3-size": headerSize3,
  "--zettlr-editor-header-4-size": headerSize4,
  "--zettlr-editor-header-5-size": headerSize5,
  "--zettlr-editor-header-6-size": headerSize6,
  "--zettlr-editor-error-color": errorColor,
  "--zettlr-editor-pandoc-div-generic": pandocDivDark.generic,
  "--zettlr-editor-pandoc-div-result": pandocDivDark.result,
  "--zettlr-editor-pandoc-div-definition": pandocDivDark.definition,
  "--zettlr-editor-pandoc-div-explanation": pandocDivDark.explanation,
  "--zettlr-editor-pandoc-div-task": pandocDivDark.task,
  "--zettlr-editor-pandoc-div-warning": pandocDivDark.warning,
  "--zettlr-editor-pandoc-div-proof": pandocDivDark.proof,
  "--zettlr-editor-pandoc-div-float": pandocDivDark.float,
  "--zettlr-editor-review-region-bg": reviewDark.regionBg,
  "--zettlr-editor-review-region-accent": reviewDark.regionAccent,
  "--zettlr-editor-review-insert-mark-bg": reviewDark.insertMarkBg,
  "--zettlr-editor-review-delete-bg": reviewDark.deleteBg,
  "--zettlr-editor-review-delete-accent": reviewDark.deleteAccent,
  "--zettlr-editor-annotation-mark-bg": annotationDark.markBg,
  "--zettlr-editor-annotation-mark-active-bg": annotationDark.markActiveBg,
  "--zettlr-editor-annotation-mark-resolved-bg": annotationDark.markResolvedBg,
  "--zettlr-editor-annotation-marker-bg": annotationDark.markerBg,
  "--zettlr-editor-annotation-marker-fg": annotationDark.markerFg,
  "--zettlr-editor-annotation-marker-active-bg": annotationDark.markerActiveBg,
  "--zettlr-editor-annotation-marker-resolved-bg": annotationDark.markerResolvedBg,
  "--zettlr-editor-annotation-marker-resolved-fg": annotationDark.markerResolvedFg,
  "--zettlr-editor-annotation-marker-orphaned-fg": annotationDark.markerOrphanedFg,
  "--zettlr-editor-annotation-draft-border": annotationDark.draftBorder,
  "--zettlr-editor-annotation-line-active-bg": annotationDark.lineActiveBg,
  "--zettlr-editor-opacity": opacity,
  "--zettlr-editor-line-decoration": linkDecoration,
};

export const defaultLight = EditorView.theme(
  {
    "&": defaultVarsLight,
  },
  { dark: false },
);

export const defaultDark = EditorView.theme(
  {
    "&": defaultVarsDark,
  },
  { dark: true },
);

export const editorTheme = EditorView.baseTheme({
  ".cm-scroller": {
    font: "var(--zettlr-editor-font-size) var(--zettlr-editor-font)",
    lineHeight: "var(--zettlr-editor-line-height)",
    color: "var(--zettlr-editor-scroller-color)",
    backgroundColor: "var(--zettlr-editor-scroller-bg)",
    // The page moves together with its text. Chromium otherwise moves the last
    // picture of the page by itself and shows an empty page until the editor
    // has drawn the lines of the new place. A background that is fixed to the
    // window makes Chromium wait for the frame in which the page is painted, and
    // CodeMirror draws the new lines in that same frame. VS Code scrolls this
    // way too: its editor sets the scroll position and draws the lines of the
    // new place in one frame.
    backgroundImage: "linear-gradient(transparent, transparent)",
    backgroundAttachment: "fixed",
  },
  // A line is painted by itself, so that a letter repaints its own line and not
  // the formulas of the whole page. Typeset formulas hold many small boxes.
  ".cm-line": { isolation: "isolate" },
  // Copied with my blood from the DOM; the example on the website is wrong.
  // What stands in the editor inherits the selection color from it. A rule for
  // `::selection` of every descendant gives each box of each typeset formula a
  // selection style of its own, and the page waits for all of them.
  "&.cm-focused .cm-scroller .cm-layer.cm-selectionLayer .cm-selectionBackground, &::selection": {
    background: "var(--zettlr-editor-selection-color)",
  },
  /**
   * Cursor blink animation.
   *
   * NOTE: We need to precisely override the way CodeMirror implements its
   * blink-animation.
   *
   * 1.) CodeMirror switches between "cm-blink" and "cm-blink2" classes:
   *     https://discuss.codemirror.net/t/custom-cursor-like-in-monaco-editor/5705/5
   * 2.) It uses two identical animations for that.
   * 3.) It uses a "step" animation to make the transition "harsh"
   * 4.) For the animation source code, see:
   *     https://github.com/codemirror/view/blob/main/src/theme.ts
   *
   * Our changes:
   * * Remove the steps(1)-function to remove the harsh transitions.
   * * Make the transition more smooth with a 15% opacity transition period.
   */
  "&.cm-focused > .cm-scroller > .cm-cursorLayer": {
    animation: "cm-blink 1.2s infinite",
  },
  "@keyframes cm-blink": {
    "0%": { opacity: 1 },
    "10%": { opacity: 1 },
    "25%": { opacity: 0 },
    "60%": { opacity: 0 },
    "75%": { opacity: 1 },
    "100%": { opacity: 1 },
  },
  "@keyframes cm-blink2": {
    "0%": { opacity: 1 },
    "10%": { opacity: 1 },
    "25%": { opacity: 0 },
    "60%": { opacity: 0 },
    "75%": { opacity: 1 },
    "100%": { opacity: 1 },
  },

  ".cm-monospace": {
    color: "var(--zettlr-editor-code-color)",
  },
  ".cm-block-comment": {
    font: "var(--zettlr-editor-font-size) var(--zettlr-editor-code-font)",
  },
  ".cm-inline-math": {
    color: "var(--zettlr-editor-code-color)",
  },
  ".citeproc-citation": {
    color: "var(--zettlr-editor-citation-color)",
    cursor: "pointer",
  },
  ".citeproc-citation:hover": {
    textDecoration: "underline",
  },
  ".code-block-line-background": {
    backgroundColor: "var(--zettlr-editor-code-bg)",
  },
  ".inline-code-background": {
    backgroundColor: "var(--zettlr-editor-code-bg)",
  },
  ".cm-escape": {
    color: "var(--zettlr-editor-escape-color)",
  },
  ".blockquote-wrapper": {
    borderLeftColor: "var(--zettlr-editor-primary-color)",
  },
  ".citeproc-citation.error": {
    color: "var(--zettlr-editor-error-color)",
  },
  ".cm-citation-mark": {
    font: "var(--zettlr-editor-font-size) var(--zettlr-editor-code-font)",
    color: "var(--zettlr-editor-citation-color)",
  },
  ".cm-citation-at-sign": {
    font: "var(--zettlr-editor-font-size) var(--zettlr-editor-code-font)",
    color: "var(--zettlr-editor-citation-color)",
  },
  ".cm-citation-citekey": {
    color: "var(--zettlr-editor-secondary-color)",
  },
  ".cm-citation-locator": {
    font: "var(--zettlr-editor-emphasis-style) var(--zettlr-editor-font-size) var(--zettlr-editor-font)",
    textDecoration: "var(--zettlr-editor-line-decoration)",
  },
  ".cm-citation-suppress-author-flag": {
    color: "var(--zettlr-editor-error-color)",
  },
  // For more diversity, don't color the link marks
  ".cm-link.cm-code-mark": {
    color: "inherit",
  },
  // Don't change the font for `*`, `-`, and `_`, `#` etc. formatting characters
  ".cm-code-mark:not(.cm-emphasis, .cm-strong, .cm-list)": {
    font: "var(--zettlr-editor-code-style) var(--zettlr-editor-font-size) var(--zettlr-editor-code-font)",
  },
  ".cm-code-mark": {
    color: "var(--zettlr-editor-primary-color)",
  },
  ".cm-cursor-primary": {
    background: "var(--zettlr-editor-primary-color)",
  },
  ".cm-cursor-secondary": {
    background: "var(--zettlr-editor-error-color)",
  },
  ".cm-dropCursor": {
    borderLeftColor: "var(--zettlr-editor-primary-color)",
  },
  ".cm-emphasis": {
    fontStyle: "var(--zettlr-editor-emphasis-style)",
  },
  // Shown when a region is folded
  ".cm-foldPlaceholder": {
    backgroundColor: "transparent",
    borderColor: "var(--zettlr-editor-primary-color)",
  },
  ".cm-gutters": {
    font: "var(--zettlr-editor-font-size) var(--zettlr-editor-code-font)",
  },
  ".cm-highlight": {
    backgroundColor: "var(--zettlr-editor-highlight-color)",
  },
  ".cm-strikethrough:not(.cm-code-mark)": {
    textDecoration: "line-through",
    textDecorationThickness: "2px",
  },
  ".cm-hr": {
    font: "var(--zettlr-editor-strong-style) var(--zettlr-editor-font-size) var(--zettlr-editor-font)",
    color: "var(--zettlr-editor-primary-color)",
  },
  ".cm-info-string": {
    opacity: "var(--zettlr-editor-opacity)",
  },
  ".cm-link": {
    color: "var(--zettlr-editor-primary-color)",
    textDecoration: "var(--zettlr-editor-line-decoration)",
  },
  ".cm-preview-link": {
    borderRadius: "0.25em",
    padding: "0 0.18em",
    margin: "0 0.06em",
    backgroundColor: "color-mix(in srgb, currentColor 10%, transparent)",
    cursor: "pointer",
  },
  ".cm-preview-link:hover": {
    backgroundColor: "color-mix(in srgb, currentColor 20%, transparent)",
  },
  ".cm-string": {
    color: "var(--zettlr-editor-secondary-color)",
  },
  ".cm-strong": {
    fontWeight: "var(--zettlr-editor-strong-style)",
  },
  ".cm-url": {
    color: "var(--zettlr-editor-primary-color)",
    textDecoration: "var(--zettlr-editor-line-decoration)",
  },
  ".cm-yaml-frontmatter-start": {
    font: "var(--zettlr-editor-strong-style) var(--zettlr-editor-font-size) var(--zettlr-editor-code-font)",
    color: "var(--zettlr-editor-primary-color)",
  },
  ".cm-yaml-frontmatter-end": {
    font: "var(--zettlr-editor-strong-style) var(--zettlr-editor-font-size) var(--zettlr-editor-code-font)",
    color: "var(--zettlr-editor-primary-color)",
  },
  // Provide the default YAML frontmatter indicator
  ".cm-yaml-frontmatter-start::after": {
    color: "var(--zettlr-editor-accent-color)",
    backgroundColor: "var(--zettlr-editor-accent-bg)",
  },
  ".cm-zkn-link": {
    textDecoration: "var(--zettlr-editor-line-decoration)",
  },
  ".cm-zkn-tag": {
    color: "var(--zettlr-editor-primary-color)",
  },
  ".mermaid-chart.error": {
    font: "var(--zettlr-editor-font-size) var(--zettlr-editor-code-font)",
    color: "var(--zettlr-editor-error-color)",
  },
  "pandoc-div-info-wrapper": {
    backgroundColor: "var(--zettlr-editor-scroller-bg)",
  },
  ".cm-heading": {
    textDecoration: "var(--zettlr-editor-line-decoration)",
  },
  // ATX heading level is semantic data. These six classes are only the six
  // editor presentation sizes; deeper Pandoc headings reuse size 6.
  ".cm-line.cm-pandoc-heading-size-1:not(:has(.cm-quote))": {
    font: "var(--zettlr-editor-header-style) var(--zettlr-editor-header-1-size) var(--zettlr-editor-font)",
    // TODO: find a better way to override the `cm-code-mark` styling above
    "--zettlr-editor-code-style": "var(--zettlr-editor-header-style)",
  },
  ".cm-line.cm-pandoc-heading-size-2:not(:has(.cm-quote))": {
    font: "var(--zettlr-editor-header-style) var(--zettlr-editor-header-2-size) var(--zettlr-editor-font)",
    "--zettlr-editor-code-style": "var(--zettlr-editor-header-style)",
  },
  ".cm-line.cm-pandoc-heading-size-3:not(:has(.cm-quote))": {
    font: "var(--zettlr-editor-header-style) var(--zettlr-editor-header-3-size) var(--zettlr-editor-font)",
    "--zettlr-editor-code-style": "var(--zettlr-editor-header-style)",
  },
  ".cm-line.cm-pandoc-heading-size-4:not(:has(.cm-quote))": {
    font: "var(--zettlr-editor-header-style) var(--zettlr-editor-header-4-size) var(--zettlr-editor-font)",
    "--zettlr-editor-code-style": "var(--zettlr-editor-header-style)",
  },
  ".cm-line.cm-pandoc-heading-size-5:not(:has(.cm-quote))": {
    font: "var(--zettlr-editor-header-style) var(--zettlr-editor-header-5-size) var(--zettlr-editor-font)",
    "--zettlr-editor-code-style": "var(--zettlr-editor-header-style)",
  },
  ".cm-line.cm-pandoc-heading-size-6:not(:has(.cm-quote))": {
    font: "var(--zettlr-editor-header-style) var(--zettlr-editor-header-6-size) var(--zettlr-editor-font)",
    "--zettlr-editor-code-style": "var(--zettlr-editor-header-style)",
  },
});
