/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        FlowmarkServer specs
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The client of the installed `flowmark-server`: what crosses
 *                  the protocol, and what a caller gets when the server is
 *                  not there, stops, refuses or takes too long.
 *
 * END HEADER
 */

import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { FlowmarkFailure, FlowmarkServer } from "source/workspace-service/flowmark";
import { parseAnnotatedText } from "source/workspace-service/language-tool/http-api";

const LIMITS = { timeoutMs: 60_000 };
const FORMATTING = { tabSize: 4, insertSpaces: true };
const TWO_SENTENCES = "The cat sat. The dog ran.\n";

/** The programs that this process started and that run. */
function children(): number[] {
  const listed = spawnSync("ps", ["-o", "pid=,args=", "--ppid", String(process.pid)], {
    encoding: "utf8",
  });
  return listed.stdout
    .split("\n")
    .filter((line) => line.includes("flowmark-server"))
    .map((line) => Number.parseInt(line, 10));
}

function failure(kind: string) {
  return (error: unknown): boolean => error instanceof FlowmarkFailure && error.kind === kind;
}

describe("the client of Flowmark's language server", function () {
  this.timeout(120_000);

  let directory: string;
  let flowmark: FlowmarkServer;

  const rules = async (text: string, documentPath = ""): Promise<unknown[]> =>
    (await flowmark.diagnostics({ path: documentPath, text }, {}, LIMITS)).map(({ code }) => code);

  before(async function () {
    directory = await mkdtemp(path.join(tmpdir(), "zettlr-flowmark-server-"));
    flowmark = new FlowmarkServer(process.env);
  });

  after(async function () {
    await flowmark.shutdown();
    await rm(directory, { recursive: true, force: true });
  });

  it("reads TeX math as math and reports what no normalization decides", async function () {
    const mathematical = "The classes $x_i$, \\(y_j\\), and \\underline{z_k} are mathematical.\n";
    assert.deepEqual(await rules(mathematical), []);
    assert.deepEqual(await rules("Use _emphasis_ in prose.\n"), []);
    const found = await rules("The map $Hom_R(M,N)$ has component $x_i_j$ and value $x_{i$.\n");
    for (const rule of ["math/bare-operator", "math/repeated-subscript", "math/unclosed-group"]) {
      assert.ok(found.includes(rule), rule);
    }
  });

  it("divides a text into prose and markup, as a check of LanguageTool takes it", async function () {
    const text = "A pair $(Y,C)$ of *surfaces*.\n";
    const { annotation } = parseAnnotatedText(
      await flowmark.annotatedText({ path: "", text }, LIMITS),
    );
    const parts = annotation.map((part) => ("text" in part ? part.text : part.markup));
    assert.equal(parts.join(""), text);
    const math = annotation.find((part) => "markup" in part && part.markup.includes("(Y,C)"));
    assert(math !== undefined && "markup" in math);
    assert.notEqual(math.interpretAs ?? "", "", "a word stands for the formula");
  });

  it("resolves the files that a document names from its folder", async function () {
    const text = "---\ncsl: styles/does-not-exist.csl\n---\n\n[missing](does-not-exist.md)\n";
    const found = await rules(text, path.join(directory, "document.md"));
    assert.ok(found.includes("link/missing-local-target"));
    assert.ok(found.includes("pandoc/missing-resource"));
  });

  it("gives each request its own settings and its own text of one document", async function () {
    const documentPath = path.join(directory, "one.md");
    const [semantic, plain, found] = await Promise.all([
      flowmark.format(
        { path: documentPath, text: TWO_SENTENCES },
        { semantic: true },
        FORMATTING,
        LIMITS,
      ),
      flowmark.format(
        { path: documentPath, text: TWO_SENTENCES },
        { semantic: false },
        FORMATTING,
        LIMITS,
      ),
      rules("Let $sin x = 0$.\n", documentPath),
    ]);
    assert.deepEqual(
      semantic.map(({ newText }) => newText),
      ["The cat sat.\nThe dog ran.\n"],
    );
    assert.deepEqual(plain, []);
    assert.deepEqual(found, ["math/bare-operator"]);
  });

  it("leaves punctuation before the end of display math where the author wrote it", async function () {
    const text =
      "Text.\n$$\nx = y\n.$$\nMore text.\n\n\\begin{align*}\na = b\n.\\end{align*}\n\nLast line.\n";
    const edits = await flowmark.format({ path: "", text }, { semantic: true }, FORMATTING, LIMITS);
    assert.deepEqual(edits, []);
  });

  it("rejects with the reason of an abort, and answers the next request", async function () {
    const cancelled = new AbortController();
    const reason = new Error("The text changed.");
    const lint = flowmark.diagnostics(
      { path: "", text: "Let $sin x = 0$.\n".repeat(2_000) },
      {},
      { ...LIMITS, signal: cancelled.signal },
    );
    setTimeout(() => {
      cancelled.abort(reason);
    }, 50);
    await assert.rejects(lint, reason);
    assert.deepEqual(await rules("Let $sin x = 0$.\n"), ["math/bare-operator"]);
  });

  it("names the time limit of a request that ran out of it", async function () {
    const text = "Let $sin x = 0$.\n".repeat(2_000);
    await assert.rejects(
      flowmark.diagnostics({ path: "", text }, {}, { timeoutMs: 1 }),
      failure("flowmark-timeout"),
    );
  });

  it("keeps one process, and starts another one after it ended", async function () {
    await rules("Text.\n");
    const [first, ...others] = children();
    assert.deepEqual(others, []);
    const lint = rules("Let $sin x = 0$.\n".repeat(2_000));
    const rejected = assert.rejects(lint, failure("flowmark-error"));
    await new Promise((resolve) => setTimeout(resolve, 50));
    process.kill(first, "SIGKILL");
    await rejected;
    assert.deepEqual(await rules("Let $sin x = 0$.\n"), ["math/bare-operator"]);
    assert.notDeepEqual(children(), [first]);
  });

  it("answers the requests that it has before a restart ends its process", async function () {
    await rules("Text.\n");
    const [first] = children();
    const lint = rules("Let $sin x = 0$.\n");
    await new Promise((resolve) => setTimeout(resolve, 20));
    flowmark.restart();
    assert.deepEqual(await rules("Text.\n"), []);
    assert.deepEqual(await lint, ["math/bare-operator"]);
    const deadline = Date.now() + 10_000;
    while (children().includes(first) && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    assert.equal(children().includes(first), false);
    assert.equal(children().length, 1);
  });

  it("reports a Flowmark that is not installed", async function () {
    const absent = new FlowmarkServer(process.env, {
      command: path.join(directory, "no-such-flowmark-server"),
      args: [],
    });
    await assert.rejects(
      absent.diagnostics({ path: "", text: "" }, {}, LIMITS),
      failure("flowmark-absent"),
    );
    await absent.shutdown();
  });

  it("reports a server that ends before it answers, with its standard error", async function () {
    const program = path.join(directory, "broken");
    await writeFile(program, "#!/bin/sh\necho 'no pandoc here' >&2\nexit 3\n");
    await chmod(program, 0o755);
    const broken = new FlowmarkServer(process.env, { command: program, args: [] });
    await assert.rejects(broken.diagnostics({ path: "", text: "" }, {}, LIMITS), (error) => {
      assert.ok(error instanceof FlowmarkFailure);
      assert.equal(error.kind, "flowmark-error");
      assert.match(error.message, /no pandoc here/u);
      return true;
    });
    await broken.shutdown();
  });

  it("ends its process at the shutdown", async function () {
    await rules("Text.\n");
    await flowmark.shutdown();
    assert.deepEqual(children(), []);
  });
});
