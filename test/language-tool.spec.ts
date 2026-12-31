/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Tests of the LanguageTool check
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     An editor's language client and the workspace service, with
 *                  the installed LanguageTool, and with a server that speaks
 *                  its HTTP API and has fixed findings.
 *
 * END HEADER
 */

import "./provision-renderer-window-seams";
import { strict as assert } from "node:assert";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { text as textOf } from "node:stream/consumers";
import { setTimeout as sleep } from "node:timers/promises";
import type { ExternalDiagnostic } from "@common/diagnostics/external-linter";
import { LanguageClient } from "@common/modules/language-client/language-client";
import { type ConfigOptions, getConfigTemplate } from "@providers/config/get-config-template";
import { LocalLanguageTool } from "source/workspace-service/language-tool/local-server";
import { ServiceConfig } from "source/workspace-service/service-config";
import {
  IndexedFiles,
  LanguageService,
  openTestDocument,
  type TestDocument,
} from "./language-service-seam";

interface Finding {
  words: string;
  id: string;
  issueType: string;
  replacements?: string[];
}

/** A server with the HTTP API of LanguageTool that finds these words. */
class FixedLanguageTool {
  findings: Finding[] = [];
  /** The parameters of each check. */
  readonly checks: URLSearchParams[] = [];
  /** Answers the check; a test replaces it to answer later, or otherwise. */
  answer = (response: ServerResponse, matches: unknown[]): void => {
    response.end(
      JSON.stringify({
        language: { name: "French", code: "fr", detectedLanguage: { name: "French", code: "fr" } },
        matches,
      }),
    );
  };
  private readonly server = createServer((request, response) => {
    void this.serve(request, response);
  });

  private async serve(request: IncomingMessage, response: ServerResponse): Promise<void> {
    response.setHeader("Content-Type", "application/json");
    if (request.url === "/v2/languages") {
      response.end(
        JSON.stringify([
          { name: "French", code: "fr", longCode: "fr" },
          { name: "English", code: "en", longCode: "en-US" },
          { name: "English", code: "en", longCode: "en-US" },
        ]),
      );
      return;
    }
    assert.equal(request.url, "/v2/check");
    const parameters = new URLSearchParams(await textOf(request));
    this.checks.push(parameters);
    const { annotation } = JSON.parse(parameters.get("data") ?? "") as {
      annotation: Array<{ text?: string; markup?: string }>;
    };
    const whole = annotation.map(({ text, markup }) => text ?? markup).join("");
    const matches = this.findings.map(({ words, id, issueType, replacements = [] }) => ({
      message: `About ${words}`,
      offset: whole.indexOf(words),
      length: words.length,
      replacements: replacements.map((value) => ({ value })),
      rule: { id, description: `Rule ${id}`, issueType, category: { id: "C", name: "Category" } },
    }));
    this.answer(response, matches);
  }

  async listen(): Promise<string> {
    await new Promise<void>((resolve) => {
      this.server.listen(0, "127.0.0.1", resolve);
    });
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  async close(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise((resolve) => this.server.close(resolve));
  }
}

/** The Java processes of LanguageTool below this process. */
function localServers(settingsFile: string): string[] {
  const { stdout } = spawnSync("ps", ["-eo", "pid=,args="], { encoding: "utf8" });
  return stdout.split("\n").filter((line) => line.includes(settingsFile));
}

describe("The LanguageTool check", function () {
  this.timeout(100_000);

  let directory: string;
  let options: ConfigOptions;
  let config: ServiceConfig;
  let service: LanguageService;
  let client: LanguageClient;

  function configure(
    change: (languageTool: ConfigOptions["editor"]["lint"]["languageTool"]) => void,
  ): void {
    options = structuredClone(options);
    change(options.editor.lint.languageTool);
    config.replace(options, "editor.lint.languageTool.provider");
  }

  function open(text: string): TestDocument {
    return openTestDocument(client, path.join(directory, "a.md"), text);
  }

  async function check(document: TestDocument, language = "en-US") {
    const answer = await document.languageDocument?.languageTool(language);
    assert(answer !== undefined);
    return answer;
  }

  function marked(document: TestDocument, diagnostics: ExternalDiagnostic[]): string[] {
    return diagnostics.map(({ from, to }) => document.state.sliceDoc(from, to));
  }

  /** Resolves when the document hears that its diagnostics are others now. */
  async function refreshed(document: TestDocument, change: () => void): Promise<void> {
    await new Promise<void>((resolve) => {
      assert(document.languageDocument !== undefined);
      document.languageDocument.onDiagnosticsChanged = resolve;
      change();
    });
  }

  beforeEach(async function () {
    directory = await mkdtemp(path.join(tmpdir(), "zettlr-language-tool-"));
    options = getConfigTemplate("en-US");
    config = new ServiceConfig(options);
    configure((languageTool) => {
      languageTool.active = true;
      languageTool.provider = "cli";
    });
    service = new LanguageService(new IndexedFiles(), config, directory);
    client = new LanguageClient((take) => take(service.connect()));
  });

  afterEach(async function () {
    service.close();
    await Promise.all([service.languageTool.shutdown(), service.flowmark.shutdown()]);
    await rm(directory, { recursive: true, force: true });
  });

  describe("with the LanguageTool of this computer", function () {
    it("reads the math of a document as part of its sentences", async function () {
      const document = open(
        [
          "By the work of AET23, to each diagram one can associated a pair $(Y,C)$ where $Y$ is a surface.",
          "",
          "The boundary lattice associated to $\\eta$ is",
          "",
          "$$\\bdlattice{T}{\\eta}=\\eta^\\perp,$$",
          "",
          "which has signature $(1,n-1)$.",
          "",
        ].join("\n"),
      );
      const { diagnostics, reading } = await check(document);
      assert.deepEqual(marked(document, diagnostics), ["associated"]);
      const [{ source, severity, actions }] = diagnostics;
      assert.equal(source, "language-tool(grammar)");
      assert.equal(severity, "warning");
      assert.equal(actions?.[0].name, "associate");
      assert.equal(reading?.supportedLanguages.includes("de-DE"), true);
    });

    it("keeps one server for all checks, and ends it when the author chooses another", async function () {
      const settings = path.join(directory, "languagetool.properties");
      const document = open("This is a apple.\n");
      assert.deepEqual(marked(document, (await check(document)).diagnostics), ["a"]);
      const before = localServers(settings);
      assert.notEqual(before.length, 0);
      document.dispatch({ changes: { from: 0, insert: "An owl has a eye. " } });
      assert.deepEqual(marked(document, (await check(document)).diagnostics), ["a", "a"]);
      assert.deepEqual(localServers(settings), before);
      configure((languageTool) => {
        languageTool.active = false;
      });
      assert.deepEqual((await check(document)).diagnostics, []);
      await service.languageTool.shutdown();
      assert.deepEqual(localServers(settings), []);
    });

    it("says why it does not start", async function () {
      const settings = path.join(directory, "other.properties");
      const local = new LocalLanguageTool(settings, { ...process.env, PATH: directory });
      await assert.rejects(local.url(), /languagetool.*It is not on the PATH/su);
      await writeFile(
        path.join(directory, "languagetool"),
        "#!/bin/sh\necho no Java here >&2\nexit 3\n",
        { mode: 0o755 },
      );
      await assert.rejects(local.url(), /no Java here/u);
    });

    it("leaves no server behind when the process of the service is killed", async function () {
      const settings = path.join(directory, "languagetool.properties");
      const entry = path.join(directory, "service.ts");
      await writeFile(
        entry,
        `import { LocalLanguageTool } from ${JSON.stringify(
          path.resolve("source/workspace-service/language-tool/local-server.ts"),
        )};
        void new LocalLanguageTool(${JSON.stringify(settings)}, process.env)
          .url()
          .then((url) => console.log(url));`,
      );
      const running = spawn(process.execPath, ["--import", "tsx", entry], {
        stdio: ["ignore", "pipe", "inherit"],
      });
      const [url] = (await once(running.stdout, "data")) as [Buffer];
      assert.match(url.toString(), /^http:/u);
      assert.notEqual(localServers(settings).length, 0);
      running.kill("SIGKILL");
      while (localServers(settings).length > 0) {
        await sleep(100);
      }
    });
  });

  describe("with another server", function () {
    let server: FixedLanguageTool;

    beforeEach(async function () {
      server = new FixedLanguageTool();
      const url = await server.listen();
      configure((languageTool) => {
        languageTool.provider = "custom";
        languageTool.customServer = ` ${url}/ `;
      });
    });

    afterEach(async function () {
      await server.close();
    });

    it("gives the findings as places in the text, with what the author can do", async function () {
      server.findings = [
        { words: "wrod", id: "SPELL", issueType: "misspelling", replacements: ["word", "world"] },
        { words: "a $x$", id: "ARTICLE", issueType: "grammar", replacements: ["an x"] },
        { words: "x_1", id: "INSIDE", issueType: "grammar" },
        { words: "very", id: "VERY", issueType: "style" },
      ];
      const document = open("😀 A wrod and a $x$ and $x_1$ very.\n");
      const { diagnostics, reading } = await check(document, "auto");
      assert.deepEqual(marked(document, diagnostics), ["wrod", "a $x$", "very"]);
      assert.deepEqual(
        diagnostics.map(({ severity, source, actions }) => [
          severity,
          source,
          actions?.map(({ name }) => name),
        ]),
        [
          ["error", "language-tool(misspelling)", ["word", "world", "Disable Rule"]],
          ["warning", "language-tool(grammar)", ["Disable Rule"]],
          ["info", "language-tool(style)", ["Disable Rule"]],
        ],
      );
      assert.deepEqual(diagnostics[2].actions?.[0], {
        kind: "command",
        name: "Disable Rule",
        command: "language-tool:disable-rule",
        markClass: "cm-ltDisableAction",
        payload: { id: "VERY", description: "Rule VERY", category: "Category" },
      });
      assert.deepEqual(reading, {
        language: "auto",
        detectedLanguage: "fr",
        supportedLanguages: ["fr", "en-US"],
      });
    });

    it("checks in the language of the front matter until the author chooses one", async function () {
      const document = open("---\nlang: de-DE\n---\n\nEin Text.\n");
      const languages: Array<string | undefined> = [];
      for (const chosen of [undefined, "auto", "fr"]) {
        const answer = await document.languageDocument?.languageTool(chosen);
        languages.push(answer?.reading?.language);
      }
      document.dispatch({ changes: { from: 0, to: document.state.doc.line(4).from } });
      languages.push((await document.languageDocument?.languageTool())?.reading?.language);
      assert.deepEqual(languages, ["de-DE", "auto", "fr", "auto"]);
      assert.deepEqual(
        server.checks.map((parameters) => parameters.get("language")),
        languages,
      );
    });

    it("sends the preferences, and the account only to the server of languagetool.org", async function () {
      configure((languageTool) => {
        languageTool.level = "picky";
        languageTool.motherTongue = " de ";
        languageTool.variants = { en: "en-GB", de: "de-AT", pt: "pt-BR", ca: "ca-ES" };
        languageTool.ignoredRules = [
          { id: "ONE", description: "", category: "" },
          { id: "TWO", description: "", category: "" },
        ];
        languageTool.username = "author";
        languageTool.apiKey = "key";
      });
      const document = open("Some text.\n");
      await check(document, "auto");
      await check(document, "fr");
      const sent = server.checks.map((parameters) => {
        parameters.delete("data");
        return Object.fromEntries(parameters);
      });
      const preferences = { level: "picky", motherTongue: "de", disabledRules: "ONE,TWO" };
      assert.deepEqual(sent, [
        { ...preferences, language: "auto", preferredVariants: "en-GB,de-AT,pt-BR,ca-ES" },
        { ...preferences, language: "fr" },
      ]);
    });

    it("has other findings after a word enters the dictionary, without another check", async function () {
      server.findings = [
        { words: "wrod", id: "SPELL", issueType: "misspelling" },
        { words: "very", id: "VERY", issueType: "style" },
      ];
      const document = open("A wrod very.\n");
      assert.equal((await check(document)).diagnostics.length, 2);
      await refreshed(document, () => {
        service.dictionaries.add("wrod");
      });
      assert.deepEqual(marked(document, (await check(document)).diagnostics), ["very"]);
      assert.equal(server.checks.length, 1);
    });

    it("checks again after the author disables a rule", async function () {
      server.findings = [{ words: "very", id: "VERY", issueType: "style" }];
      const document = open("A word very.\n");
      assert.equal((await check(document)).diagnostics.length, 1);
      server.findings = [];
      await refreshed(document, () => {
        configure((languageTool) => {
          languageTool.ignoredRules = [{ id: "VERY", description: "", category: "" }];
        });
      });
      assert.deepEqual((await check(document)).diagnostics, []);
      assert.equal(server.checks[1].get("disabledRules"), "VERY");
    });

    it("ends the check of a text that is gone", async function () {
      const ended = new Promise<void>((resolve) => {
        server.answer = (response) => {
          response.once("close", resolve);
          document.dispatch({ changes: { from: 0, insert: "New " } });
        };
      });
      const document = open("Some text.\n");
      assert.equal(await document.languageDocument?.languageTool("en-US"), undefined);
      await ended;
    });

    it("gives the cause of a check that failed, and checks again at the next request", async function () {
      const document = open("Some text.\n");
      const { answer } = server;
      server.answer = (response) => {
        response.statusCode = 400;
        response.end("Error: 'xx' is not a language code");
      };
      await assert.rejects(
        check(document, "xx"),
        /status 400: Error: 'xx' is not a language code/u,
      );
      server.answer = answer;
      assert.deepEqual((await check(document, "xx")).diagnostics, []);
      await server.close();
      await assert.rejects(check(document), /No connection to LanguageTool/u);
      configure((languageTool) => {
        languageTool.customServer = " ";
      });
      await assert.rejects(check(document), /no server URL is configured/u);
    });
  });
});
