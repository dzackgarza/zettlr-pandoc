import { strict as assert } from "assert";
import {
  defaultEditorSettings,
  editorSettingsSchema,
  type JsonValue,
  readEditorSettings,
  refusalOfSetting,
  type Translate,
} from "../src/settings";

const translate: Translate = (message, ...values) =>
  values.reduce<string>((text, value) => text.replace("%s", String(value)), message);

/** For each setting a value that no configuration file may hold. */
const REFUSED: Record<string, JsonValue> = {
  muteLines: "no",
  selectedDicts: "en-GB",
  "display.theme": "paris",
  "display.previewModeShowSyntaxWhenCursorIsAdjacent": 1,
  "display.imageWidth": 0,
  "display.imageHeight": 101,
  "display.renderingMode": "source",
  "display.renderCitations": "yes",
  "display.renderIframes": "yes",
  "display.renderImages": "yes",
  "display.renderLinks": "yes",
  "display.renderMath": "yes",
  "display.renderTasks": "yes",
  "display.renderHTags": "yes",
  "display.renderEmphasis": "yes",
  "display.renderPandoc": "yes",
  "display.renderHorizontalRules": "yes",
  "editor.autocompleteWithEnter": null,
  "editor.autocompleteWithTab": null,
  "editor.showLinkPreviews": null,
  "editor.showWhitespace": null,
  "editor.showMarkdownLineNumbers": null,
  "editor.enableTableHelper": null,
  "editor.boldFormatting": "*",
  "editor.italicFormatting": "__",
  "editor.highlightFormatting": "::",
  "editor.readabilityAlgorithm": "flesch",
  "editor.lint.languageTool.active": "yes",
  "editor.lint.languageTool.level": "strict",
  "editor.lint.languageTool.motherTongue": 1,
  "editor.lint.languageTool.variants.en": 1,
  "editor.lint.languageTool.variants.de": 1,
  "editor.lint.languageTool.variants.pt": 1,
  "editor.lint.languageTool.variants.ca": 1,
  "editor.lint.languageTool.ignoredRules": ["EN_QUOTES"],
  "editor.lint.languageTool.provider": "server",
  "editor.lint.languageTool.customServer": null,
  "editor.lint.flowmark.timeoutMs": 0,
  "editor.autoCorrect.replacements": [{ key: "->" }],
  "zkn.linkFormat": "title",
  "export.cslLibrary": 3,
  "export.cslStyle": 3,
  "zotero.localServer": 23119,
  "files.images.openWith": "gimp",
  "tikz.visualEditorCommand": false,
  "system.iframeWhitelist": "www.youtube.com",
  "shortcuts.editor": { "format-bold": 1 },
  "shortcuts.ui": [],
};

/** The content of a file that holds this one setting. */
function fileWith(option: string, value: JsonValue): JsonValue {
  return option.split(".").reduceRight<JsonValue>((inner, key) => ({ [key]: inner }), value);
}

/** The dotted path of each setting: the paths of the defaults down to a value that is no group. */
function settingsOf(value: JsonValue, path = ""): string[] {
  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value) ||
    path.startsWith("shortcuts.")
  ) {
    return [path];
  }
  return Object.entries(value).flatMap(([key, inner]) =>
    settingsOf(inner, path === "" ? key : `${path}.${key}`),
  );
}

describe("The settings that both applications read", function () {
  it("gives the defaults for an absent file and for an absent setting", function () {
    const defaults = { status: "read", settings: defaultEditorSettings() };
    assert.deepStrictEqual(readEditorSettings(null, translate), defaults);
    assert.deepStrictEqual(readEditorSettings({ editor: { lint: {} } }, translate), defaults);
  });

  it("keeps the values of the file and the defaults of the other settings", function () {
    const reading = readEditorSettings(
      { muteLines: false, editor: { lint: { languageTool: { variants: { en: "en-GB" } } } } },
      translate,
    );
    const expected = defaultEditorSettings();
    expected.muteLines = false;
    expected.editor.lint.languageTool.variants.en = "en-GB";
    assert.deepStrictEqual(reading, { status: "read", settings: expected });
  });

  it("does not read a setting that the schema does not name", function () {
    const reading = readEditorSettings(
      { darkMode: true, editor: { lint: { languageTool: { apiKey: "secret" } } } },
      translate,
    );
    assert.deepStrictEqual(reading, { status: "read", settings: defaultEditorSettings() });
  });

  it("refuses a value outside the schema of every setting and names the setting and the value", function () {
    assert.deepStrictEqual(settingsOf(defaultEditorSettings()).sort(), Object.keys(REFUSED).sort());
    for (const [option, value] of Object.entries(REFUSED)) {
      const reading = readEditorSettings(fileWith(option, value), translate);
      assert.ok(reading.status === "refused", option);
      assert.ok(reading.setting.startsWith(option), `${reading.setting} is part of ${option}`);
      assert.ok(reading.cause.includes(reading.setting), reading.cause);
      if (reading.setting === option) {
        assert.deepStrictEqual(reading.value, value);
      }
      assert.equal(refusalOfSetting(option, value, translate), reading.cause);
    }
  });

  it("names the permitted values", function () {
    const reading = readEditorSettings({ display: { theme: "paris" } }, translate);
    assert.deepStrictEqual(reading, {
      status: "refused",
      setting: "display.theme",
      value: "paris",
      cause:
        "Option display.theme must be one of: berlin, frankfurt, bielefeld, karl-marx-stadt, bordeaux.",
    });
  });

  it("names the element of a list that it refuses", function () {
    const reading = readEditorSettings(
      { selectedDicts: ["en-GB", 3], display: { imageWidth: 40 } },
      translate,
    );
    assert.deepStrictEqual(reading, {
      status: "refused",
      setting: "selectedDicts.1",
      value: 3,
      cause: "Option selectedDicts.1 has to be of type string.",
    });
  });

  it("checks one setting, one command and no setting of Zettlr alone", function () {
    assert.equal(refusalOfSetting("display.imageWidth", 40, translate), null);
    assert.equal(refusalOfSetting("shortcuts.ui.toggle-typewriter-mode", "Mod-t", translate), null);
    assert.equal(
      refusalOfSetting("shortcuts.ui.toggle-typewriter-mode", 1, translate),
      "Option shortcuts.ui.toggle-typewriter-mode has to be of type string.",
    );
    assert.equal(refusalOfSetting("darkMode", "yes", translate), null);
    assert.equal(
      refusalOfSetting("muteLines", undefined, translate),
      "Option muteLines has to be of type boolean.",
    );
  });

  it("gives defaults that the schema permits, and no caller changes them for another", function () {
    const defaults = defaultEditorSettings();
    assert.deepStrictEqual(editorSettingsSchema.parse(defaults), defaults);
    defaults.system.iframeWhitelist.push("example.org");
    defaults.editor.autoCorrect.replacements.pop();
    defaults.shortcuts.editor["format-bold"] = "Mod-x";
    const next = defaultEditorSettings();
    assert.equal(next.system.iframeWhitelist.includes("example.org"), false);
    assert.equal(
      next.editor.autoCorrect.replacements.length,
      defaults.editor.autoCorrect.replacements.length + 1,
    );
    assert.deepStrictEqual(next.shortcuts.editor, {});
  });
});
