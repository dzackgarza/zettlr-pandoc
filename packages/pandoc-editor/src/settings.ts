import { z } from "zod";
import autocorrectReplacements from "./autocorrect-replacements.json";

export type JsonValue =
  string | number | boolean | null | undefined | JsonValue[] | { [key: string]: JsonValue };

const flag = (value: boolean) => z.boolean().default(value);
const text = (value: string) => z.string().default(value);
const percent = (value: number) => z.number().min(1).max(100).default(value);

const languageToolSchema = z.object({
  active: flag(false),
  level: z.enum(["picky", "default"]).default("default"),
  motherTongue: text(""),
  variants: z
    .object({ en: text("en-US"), de: text("de-DE"), pt: text("pt-PT"), ca: text("ca-ES") })
    .prefault({}),
  ignoredRules: z
    .array(z.object({ description: z.string(), id: z.string(), category: z.string() }))
    .default([]),
  provider: z.enum(["cli", "official", "custom"]).default("cli"),
  customServer: text(""),
});

/**
 * The settings that both applications read, with the keys, the permitted
 * values and the defaults of `config.json`. A setting that the schema does not
 * name is not read.
 */
export const editorSettingsSchema = z.object({
  muteLines: flag(true),
  selectedDicts: z.array(z.string()).default([]),
  display: z
    .object({
      theme: z
        .enum(["berlin", "frankfurt", "bielefeld", "karl-marx-stadt", "bordeaux"])
        .default("berlin"),
      previewModeShowSyntaxWhenCursorIsAdjacent: flag(true),
      imageWidth: percent(100),
      imageHeight: percent(50),
      renderingMode: z.enum(["preview", "raw"]).default("preview"),
      renderCitations: flag(true),
      renderIframes: flag(true),
      renderImages: flag(true),
      renderLinks: flag(true),
      renderMath: flag(true),
      renderTasks: flag(true),
      renderHTags: flag(true),
      renderEmphasis: flag(true),
      renderPandoc: flag(true),
      renderHorizontalRules: flag(true),
    })
    .prefault({}),
  editor: z
    .object({
      autocompleteWithEnter: flag(false),
      autocompleteWithTab: flag(true),
      showLinkPreviews: flag(true),
      showWhitespace: flag(false),
      showMarkdownLineNumbers: flag(false),
      enableTableHelper: flag(true),
      boldFormatting: z.enum(["**", "__"]).default("**"),
      italicFormatting: z.enum(["_", "*"]).default("_"),
      highlightFormatting: z.enum(["span", "=="]).default("=="),
      readabilityAlgorithm: z
        .enum(["dale-chall", "gunning-fog", "coleman-liau", "automated-readability"])
        .default("dale-chall"),
      lint: z
        .object({
          languageTool: languageToolSchema.prefault({}),
          flowmark: z.object({ timeoutMs: z.number().positive().default(60_000) }).prefault({}),
        })
        .prefault({}),
      autoCorrect: z
        .object({
          replacements: z
            .array(z.object({ key: z.string(), value: z.string() }))
            .default(() => structuredClone(autocorrectReplacements)),
        })
        .prefault({}),
    })
    .prefault({}),
  zkn: z
    .object({ linkFormat: z.enum(["link|title", "title|link"]).default("link|title") })
    .prefault({}),
  export: z.object({ cslLibrary: text(""), cslStyle: text("") }).prefault({}),
  /**
   * `localServer` is the origin of Zotero's local HTTP server. The address is
   * 127.0.0.1, not localhost: the network stack of Electron stopped resolving
   * localhost there and answered ECONNREFUSED.
   */
  zotero: z
    .object({ localServer: z.string().min(1).default("http://127.0.0.1:23119") })
    .prefault({}),
  files: z
    .object({
      images: z.object({ openWith: z.enum(["zettlr", "system"]).default("system") }).prefault({}),
    })
    .prefault({}),
  tikz: z.object({ visualEditorCommand: text("visual-tikz-editor") }).prefault({}),
  system: z
    .object({
      iframeWhitelist: z.array(z.string()).default(["www.youtube.com", "player.vimeo.com"]),
    })
    .prefault({}),
  /** The key of a command by its name. An absent or empty key means the default key. */
  shortcuts: z
    .object({
      editor: z.record(z.string(), z.string()).default({}),
      ui: z.record(z.string(), z.string()).default({}),
    })
    .prefault({}),
});

export type EditorSettings = z.infer<typeof editorSettingsSchema>;

/** The defaults, in a new object for each caller. */
export function defaultEditorSettings(): EditorSettings {
  return editorSettingsSchema.parse({});
}

/** The part of the settings that decides which constructs are drawn, and how. */
export interface RenderingConfiguration {
  renderingMode: EditorSettings["display"]["renderingMode"];
  previewModeShowSyntaxWhenCursorIsAdjacent: boolean;
  renderCitations: boolean;
  renderIframes: boolean;
  renderImages: boolean;
  renderLinks: boolean;
  renderMath: boolean;
  renderTasks: boolean;
  renderHeadings: boolean;
  renderTables: boolean;
  renderEmphasis: boolean;
  renderPandoc: boolean;
  renderHorizontalRules: boolean;
  imagePreviewWidth: number;
  imagePreviewHeight: number;
  theme: EditorSettings["display"]["theme"];
}

export function renderingConfiguration({
  display,
  editor,
}: {
  display: EditorSettings["display"];
  editor: Pick<EditorSettings["editor"], "enableTableHelper">;
}): RenderingConfiguration {
  return {
    renderingMode: display.renderingMode,
    previewModeShowSyntaxWhenCursorIsAdjacent: display.previewModeShowSyntaxWhenCursorIsAdjacent,
    renderCitations: display.renderCitations,
    renderIframes: display.renderIframes,
    renderImages: display.renderImages,
    renderLinks: display.renderLinks,
    renderMath: display.renderMath,
    renderTasks: display.renderTasks,
    renderHeadings: display.renderHTags,
    renderTables: editor.enableTableHelper,
    renderEmphasis: display.renderEmphasis,
    renderPandoc: display.renderPandoc,
    renderHorizontalRules: display.renderHorizontalRules,
    imagePreviewWidth: display.imageWidth,
    imagePreviewHeight: display.imageHeight,
    theme: display.theme,
  };
}

export type SettingsReading =
  | { status: "read"; settings: EditorSettings }
  | { status: "refused"; setting: string; value: JsonValue; cause: string };

export type Translate = (message: string, ...values: (string | number)[]) => string;

function valueAt(values: JsonValue, path: PropertyKey[]): JsonValue {
  return path.reduce<JsonValue>(
    (value, key) =>
      typeof value === "object" && value !== null
        ? Object.entries(value).find(([name]) => name === String(key))?.[1]
        : undefined,
    values,
  );
}

function refusalOf(issue: z.core.$ZodIssue, setting: string, translate: Translate): string {
  switch (issue.code) {
    case "invalid_type":
      return translate("Option %s has to be of type %s.", setting, issue.expected);
    case "invalid_value":
      return translate("Option %s must be one of: %s.", setting, issue.values.join(", "));
    case "too_small":
      return translate(
        "Option %s must be at least %s (characters long).",
        setting,
        Number(issue.minimum),
      );
    case "too_big":
      return translate("Option %s may not exceed %s (characters).", setting, Number(issue.maximum));
    default:
      return `${setting}: ${issue.message}`;
  }
}

/**
 * Reads the settings from the content of `config.json`; null stands for no
 * file. An absent setting takes its default. The first value that the schema
 * does not permit refuses the reading.
 */
export function readEditorSettings(values: JsonValue, translate: Translate): SettingsReading {
  const reading = editorSettingsSchema.safeParse(values ?? {});
  if (reading.success) {
    return { status: "read", settings: reading.data };
  }
  const [issue] = reading.error.issues;
  const setting = issue.path.join(".");
  return {
    status: "refused",
    setting,
    value: valueAt(values, issue.path),
    cause: refusalOf(issue, setting, translate),
  };
}

function schemaOf(option: string): z.core.$ZodType | undefined {
  let schema: z.core.$ZodType | undefined = editorSettingsSchema;
  for (const key of option.split(".")) {
    if (schema instanceof z.ZodObject) {
      schema = schema.shape[key];
    } else if (schema instanceof z.ZodRecord) {
      schema = schema.valueType;
    } else {
      return undefined;
    }
    if (schema instanceof z.ZodDefault || schema instanceof z.ZodPrefault) {
      schema = schema.unwrap();
    }
  }
  return schema;
}

/**
 * The reason why the setting at the dotted path `option` refuses `value`. Null
 * means that the schema permits the value or does not name the setting.
 */
export function refusalOfSetting(
  option: string,
  value: JsonValue,
  translate: Translate,
): string | null {
  const schema = schemaOf(option);
  const reading = schema === undefined ? undefined : z.safeParse(schema, value);
  if (reading === undefined || reading.success) {
    return null;
  }
  const [issue] = reading.error.issues;
  return refusalOf(issue, [option, ...issue.path].join("."), translate);
}
