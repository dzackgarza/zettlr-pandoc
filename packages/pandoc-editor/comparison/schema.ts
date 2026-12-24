import { z } from "zod";

const settingName = z.enum([
  "display.renderCitations",
  "display.renderIframes",
  "display.renderImages",
  "display.renderLinks",
  "display.renderMath",
  "display.renderTasks",
  "display.renderHTags",
  "display.renderEmphasis",
  "display.renderPandoc",
  "display.renderHorizontalRules",
  "display.previewModeShowSyntaxWhenCursorIsAdjacent",
  "display.imageWidth",
  "display.imageHeight",
  "display.theme",
  "editor.enableTableHelper",
  "editor.showLinkPreviews",
  "editor.showWhitespace",
  "editor.showMarkdownLineNumbers",
  "editor.readabilityAlgorithm",
  "editor.boldFormatting",
  "editor.italicFormatting",
  "editor.highlightFormatting",
  "muteLines",
  "shortcuts.editor",
  "shortcuts.ui",
  "editor.autoCorrect.replacements",
  "selectedDicts",
  "editor.autocompleteWithEnter",
  "editor.autocompleteWithTab",
  "editor.lint",
  "zkn.linkFormat",
  "export.cslLibrary",
  "export.cslStyle",
  "zotero.localServer",
  "files.images.openWith",
  "tikz.visualEditorCommand",
  "system.iframeWhitelist",
]);

const comparisonTarget = z.union([
  z.strictObject({ role: z.enum(["button", "checkbox"]), name: z.string().min(1) }),
  z.strictObject({ text: z.string().min(2) }),
  z.strictObject({ css: z.string().min(1) }),
]);

const comparisonStep = z.discriminatedUnion("do", [
  z.strictObject({
    do: z.literal("caret"),
    line: z.int().positive(),
    column: z.int().positive(),
  }),
  z.strictObject({
    do: z.enum(["click", "mod-click", "shift-click", "hover", "context-menu"]),
    target: comparisonTarget,
  }),
  z.strictObject({
    do: z.literal("key"),
    key: z.string().regex(/^(?!.*Shift\+[a-z]$).+$/, "A letter after Shift is upper case"),
  }),
  z.strictObject({ do: z.literal("type"), text: z.string().min(1) }),
  z.strictObject({ do: z.literal("choose"), item: z.string().min(1) }),
]);

const comparisonResult = z
  .strictObject({
    shows: z.array(comparisonTarget).min(1).optional(),
    hides: z.array(comparisonTarget).min(1).optional(),
    tooltip: z.string().min(1).optional(),
    menu: z.array(z.string()).min(1).optional(),
    notice: z.string().min(1).optional(),
    source: z.string().optional(),
    opened: z.string().min(1).optional(),
    clipboard: z.string().optional(),
  })
  .refine((result) => Object.keys(result).length > 0, "The result states nothing");

const comparisonCase = z.strictObject({
  id: z.string().regex(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/),
  contract: z.strictObject({
    file: z.enum(["blocks", "links", "text-and-tables", "checks"]),
    section: z.string().regex(/^\d+(\.\d+)?$/),
    open: z.int().positive().optional(),
  }),
  text: z.string().regex(/^[a-z0-9-]+\.md$/),
  access: z.enum(["edit", "read"]),
  mode: z.enum(["preview", "raw"]),
  settings: z.partialRecord(settingName, z.json()).optional(),
  steps: z.array(comparisonStep),
  expect: comparisonResult,
  cards: z
    .strictObject({
      requirement: z.string().regex(/^FR-0([2-5]\d|6[0-4]|8[0-7])$/),
      expect: comparisonResult,
    })
    .optional(),
});

export const comparisonSet = z.array(comparisonCase).min(1);

export type SettingName = z.infer<typeof settingName>;
export type ComparisonTarget = z.infer<typeof comparisonTarget>;
export type ComparisonStep = z.infer<typeof comparisonStep>;
export type ComparisonResult = z.infer<typeof comparisonResult>;
export type ComparisonCase = z.infer<typeof comparisonCase>;
