import type { AppServiceContainer } from "source/app/app-service-container";
import type { LanguageToolIgnoredRuleEntry } from "../config/get-config-template";
import ZettlrCommand from "./zettlr-command";

/** Adds a rule to the ones that LanguageTool does not apply (workspace-service/language-tool). */
export default class AddLanguageToolIgnoreRule extends ZettlrCommand {
  constructor(app: AppServiceContainer) {
    super(app);
  }

  async run(_evt: string, rule: LanguageToolIgnoredRuleEntry): Promise<boolean> {
    const { ignoredRules } = this._app.config.get().editor.lint.languageTool;
    if (ignoredRules.some((existing) => existing.id === rule.id)) {
      return false;
    }
    this._app.config.set("editor.lint.languageTool.ignoredRules", [...ignoredRules, rule]);
    return true;
  }
}
