/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        LanguageTool
 * CVM-Role:        Controller
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The grammar check of LanguageTool. A server of LanguageTool
 *                  checks the text: one on this computer, that of
 *                  languagetool.org, or one of the author. Flowmark says what
 *                  of the text is math or TeX; the server takes that as markup
 *                  and gives its findings as places in the whole text.
 *
 * END HEADER
 */

import type { Text } from "@codemirror/state";
import type { LanguageToolReading } from "@common/language-server/diagnostics";
import type { ConfigOptions } from "@providers/config/get-config-template";
import path from "path";
import type { Diagnostic } from "vscode-languageserver-protocol";
import type { Dictionaries } from "../dictionary";
import type { FlowmarkServer } from "../flowmark";
import type { ServiceConfig } from "../service-config";
import type { ServiceProvider } from "../service-provider";
import { SharedRun } from "../shared-run";
import { languageToolFindings } from "./findings";
import {
  type AnnotatedText,
  CHECK_LIMIT_MS,
  checkText,
  type LanguageToolAnswer,
  parseAnnotatedText,
  supportedLanguages,
} from "./http-api";
import { LocalLanguageTool } from "./local-server";

type LanguageToolConfig = ConfigOptions["editor"]["lint"]["languageTool"];

export interface LanguageToolSources {
  config: Pick<ServiceConfig, "get" | "on">;
  flowmark: Pick<FlowmarkServer, "annotatedText">;
  dictionaries: Pick<Dictionaries, "isUserWord">;
  local: LocalLanguageTool;
}

export interface LanguageToolReport {
  diagnostics: Diagnostic[];
  /** Absent while the author has LanguageTool switched off. */
  reading?: LanguageToolReading;
}

/** Everything that the findings in a text depend on. */
interface Question {
  /** The address of the server; undefined for the one on this computer. */
  server: string | undefined;
  parameters: Record<string, string>;
}

interface Check {
  annotated: AnnotatedText;
  answer: LanguageToolAnswer;
  supportedLanguages: string[];
}

function remoteServer(config: LanguageToolConfig, premium: boolean): string | undefined {
  switch (config.provider) {
    case "cli":
      return undefined;
    case "official":
      return premium ? "https://api.languagetoolplus.com" : "https://api.languagetool.org";
    case "custom": {
      const server = config.customServer.trim().replace(/\/+$/u, "");
      if (server === "") {
        throw new Error(
          "The custom LanguageTool backend is selected but no server URL is configured",
        );
      }
      return server;
    }
  }
}

function questionOf(config: LanguageToolConfig, language: string): Question {
  const username = config.username.trim();
  const apiKey = config.apiKey.trim();
  const premium = config.provider === "official" && username !== "" && apiKey !== "";
  const motherTongue = config.motherTongue.trim();
  const { en, de, pt, ca } = config.variants;
  return {
    server: remoteServer(config, premium),
    parameters: {
      language,
      level: config.level,
      ...(language === "auto" ? { preferredVariants: [en, de, pt, ca].join(",") } : {}),
      ...(config.ignoredRules.length === 0
        ? {}
        : { disabledRules: config.ignoredRules.map(({ id }) => id).join(",") }),
      // An empty mother tongue is the unset state of the preference.
      ...(motherTongue === "" ? {} : { motherTongue }),
      ...(premium ? { username, apiKey } : {}),
    },
  };
}

export class LanguageTool implements ServiceProvider {
  /** The last check of each text that a document still has. */
  private readonly checks = new WeakMap<Text, { question: string; run: SharedRun<Check> }>();
  private readonly languages = new Map<string, Promise<string[]>>();

  static forUser(
    sources: Omit<LanguageToolSources, "local">,
    userData: string,
    env: NodeJS.ProcessEnv,
  ): LanguageTool {
    const local = new LocalLanguageTool(path.join(userData, "languagetool.properties"), env);
    return new LanguageTool({ ...sources, local });
  }

  constructor(private readonly sources: LanguageToolSources) {
    sources.config.on("update", () => {
      const { active, provider } = this.config;
      if (!active || provider !== "cli") {
        void sources.local.stop();
      }
    });
  }

  private get config(): LanguageToolConfig {
    return this.sources.config.get().editor.lint.languageTool;
  }

  async boot(): Promise<void> {}

  async shutdown(): Promise<void> {
    await this.sources.local.stop();
  }

  /**
   * The findings in a text.
   *
   * @param  {string}  language  A language code, or "auto" to detect the language
   */
  async check(
    documentPath: string,
    text: Text,
    language: string,
    signal: AbortSignal,
  ): Promise<LanguageToolReport> {
    if (!this.config.active) {
      return { diagnostics: [] };
    }
    const { annotated, answer, supportedLanguages } = await this.run(
      documentPath,
      text,
      questionOf(this.config, language),
    ).wait(signal);
    return {
      diagnostics: languageToolFindings(text, annotated, answer.matches, (word) =>
        this.sources.dictionaries.isUserWord(word),
      ),
      reading: {
        language,
        detectedLanguage: answer.language.detectedLanguage.code,
        supportedLanguages,
      },
    };
  }

  /** The check of a text, which everyone who asks the same shares. */
  private run(documentPath: string, text: Text, asked: Question): SharedRun<Check> {
    const question = JSON.stringify(asked);
    const last = this.checks.get(text);
    if (last?.question === question) {
      return last.run;
    }
    const forget = (): void => {
      if (this.checks.get(text)?.run === run) {
        this.checks.delete(text);
      }
    };
    const run = new SharedRun(async (signal) => {
      const [reading, server] = await Promise.all([
        this.sources.flowmark.annotatedText(
          { path: documentPath, text: text.toString() },
          { timeoutMs: CHECK_LIMIT_MS, signal },
        ),
        asked.server ?? this.sources.local.url(),
      ]);
      const annotated = parseAnnotatedText(reading);
      const [answer, supportedLanguages] = await Promise.all([
        checkText(server, annotated, asked.parameters, signal),
        this.languagesOf(server),
      ]);
      return { annotated, answer, supportedLanguages };
    }, forget);
    run.result.catch(forget); // The next request tries again.
    this.checks.set(text, { question, run });
    return run;
  }

  private async languagesOf(server: string): Promise<string[]> {
    const known = this.languages.get(server);
    if (known !== undefined) {
      return await known;
    }
    const languages = supportedLanguages(server);
    this.languages.set(server, languages);
    languages.catch(() => this.languages.delete(server));
    return await languages;
  }
}
