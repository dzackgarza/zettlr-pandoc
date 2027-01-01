/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Configuration validation specs (#164)
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Every validation rule accepts the value that the shipped
 *                  configuration template gives its option, and refuses a
 *                  value outside its ruleset. The template is the real
 *                  getConfigTemplate under the headless Electron harness,
 *                  because it reads the version and the theme from Electron.
 *                  The editor package owns the check of the settings that both
 *                  applications read.
 *
 * END HEADER
 */

// The harness must load before the configuration modules import Electron.
import "./headless-electron-harness.cjs";
import { defaultEditorSettings, readEditorSettings } from "@dzack/pandoc-editor/settings";
import { strict as assert } from "assert";
import path from "path";
import ConfigProvider from "source/app/service-providers/config";
import {
  type ConfigJsonValue,
  validationRules,
} from "source/app/service-providers/config/config-validation";
import {
  type ConfigOptions,
  type ConfigPath,
  type ConfigValue,
  getConfigTemplate,
} from "source/app/service-providers/config/get-config-template";
import LogProvider from "source/app/service-providers/log";
import { unexpectedStoreWriteFailure } from "./store-write-failure";

/** A value of the template that each rule refuses. */
const INVALID: Record<string, ConfigJsonValue> = {
  darkMode: "yes",
  darkModeEditor: "sepia",
  autoDarkMode: "always",
  fileMeta: 1,
  sorting: "random",
  newFileNamePattern: 7,
  appLang: "e",
  fileManagerMode: "wide",
  "fileManager.expandedDirectories": "/a",
  "fileManager.ignoreRules": "*.tmp",
  "fileManager.showIgnored": "no",
  "fileManager.filters.include": "md",
  "export.dir": "home",
  "export.stripTags": "no",
  "export.internalLinks": "some",
  "export.items": "pandoc",
  "zkn.idRE": 3,
  "zkn.idGen": "a",
  attachmentExtensions: ".pdf",
  debug: "no",
  "editor.fontSize": 5,
  "editor.indentUnit": 25,
  "watchdog.stabilityThreshold": 100001,
  "ui.recentFilesLimit": 0,
};

function templateValue(template: ConfigOptions, option: string): ConfigJsonValue {
  let value: ConfigJsonValue = template;
  for (const key of option.split(".")) {
    if (typeof value !== "object" || value === null || Array.isArray(value) || !(key in value)) {
      throw new Error(`The configuration template has no option "${option}".`);
    }
    value = value[key];
  }
  return value;
}

describe("Configuration validation (#164)", function () {
  const rules = validationRules();
  let template: ConfigOptions;

  before(function () {
    template = getConfigTemplate("en-US");
  });

  it("accepts the template value of every option that has a rule", function () {
    const refused = rules
      .map((rule) => rule.getKey())
      .filter((option, index) => !rules[index].validate(templateValue(template, option)));
    assert.deepStrictEqual(refused, []);
  });

  it("refuses a value outside the ruleset of every option", function () {
    assert.deepStrictEqual(rules.map((rule) => rule.getKey()).sort(), Object.keys(INVALID).sort());
    const accepted = rules
      .map((rule) => rule.getKey())
      .filter((option, index) => rules[index].validate(INVALID[option]));
    assert.deepStrictEqual(accepted, []);
  });

  it("gives the settings that both applications read their shared defaults", function () {
    assert.deepStrictEqual(
      readEditorSettings(template, (message) => message),
      {
        status: "read",
        settings: { ...defaultEditorSettings(), shortcuts: template.shortcuts },
      },
    );
  });

  it("refuses a value that the shared schema does not permit and keeps the old value", function () {
    const provider = new ConfigProvider(
      new LogProvider(),
      [path.resolve("static", "lang")],
      unexpectedStoreWriteFailure,
    );
    const refusals: Array<[ConfigPath, ConfigJsonValue]> = [
      ["muteLines", "no"],
      ["display.imageHeight", 101],
      ["editor.boldFormatting", "*"],
      ["shortcuts.ui", { "toggle-typewriter-mode": 1 }],
    ];
    for (const [option, value] of refusals) {
      const before = provider.get(option);
      assert.throws(
        () => provider.set(option, value as ConfigValue<ConfigPath>),
        new RegExp(`Option ${option}`),
      );
      assert.deepStrictEqual(provider.get(option), before);
    }
    provider.set("display.imageHeight", 40);
    assert.equal(provider.get("display.imageHeight"), 40);
  });
});
