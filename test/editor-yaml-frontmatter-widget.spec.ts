/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        YAML front matter live-rendering tests
 * CVM-Role:        Test
 * License:         GNU GPL v3
 *
 * END HEADER
 */

import "./provision-renderer-window-seams";
import { codeFolding, foldedRanges, forceParsing } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";
import { strict as assert } from "assert";
import { renderers } from "source/common/modules/markdown-editor/renderers";
import { renderYamlFrontmatter } from "source/common/modules/markdown-editor/renderers/render-yaml-frontmatter";
import {
  configField,
  getDefaultConfig,
} from "source/common/modules/markdown-editor/util/configuration";

describe("Editor renders YAML front matter as a Properties card", function () {
  const views: EditorView[] = [];

  afterEach(function () {
    for (const view of views.splice(0)) {
      view.destroy();
    }
    document.body.replaceChildren();
  });

  function createEditor(doc: string, anchor = doc.length): EditorView {
    const state = EditorState.create({
      doc,
      selection: { anchor },
      extensions: [
        markdownParser(),
        configField.init(() => getDefaultConfig()),
        codeFolding(),
        renderYamlFrontmatter,
      ],
    });
    const view = new EditorView({ state, parent: document.body });
    assert.ok(
      forceParsing(view, doc.length, 5000),
      "the syntax tree must be fully parsed before asserting",
    );
    views.push(view);
    return view;
  }

  function cardOf(view: EditorView): HTMLElement {
    const card = view.dom.querySelector<HTMLElement>(".yaml-frontmatter-card");
    assert.ok(card !== null, `expected rendered properties: ${view.dom.innerHTML}`);
    return card;
  }

  function linesOf(card: HTMLElement): string[] {
    return [...card.querySelectorAll(".cm-line")].map((line) => line.textContent ?? "");
  }

  function pressTitle(card: HTMLElement): MouseEvent {
    const heading = card.querySelector(".yaml-frontmatter-heading");
    assert.ok(heading !== null);
    const press = new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 });
    heading.dispatchEvent(press);
    return press;
  }

  const source = `---
title: Degenerations of Enriques surfaces
draft: false
tags:
  - moduli
  - K3
author:
  - name: A. Author
    affiliation: NCTS
abstract: |
  First line.
  Second line.
---

# Introduction
Body.`;

  it("draws the lines of the document in a card under a title", function () {
    const view = createEditor(source);
    const card = cardOf(view);
    assert.equal(view.state.doc.toString(), source);
    assert.equal(card.querySelector(".yaml-frontmatter-heading")?.textContent, "Properties");
    assert.equal(card.querySelector(".yaml-frontmatter-count")?.textContent, "5");
    assert.equal(card.querySelector(".yaml-frontmatter-status"), null);

    const lines = linesOf(card);
    assert.deepEqual(lines.slice(1), [
      ...source.slice(4, source.indexOf("\n---\n\n#")).split("\n"),
      "",
    ]);
    assert.doesNotMatch(lines[0], /---/);
  });

  it("has no editor of its own, so the caret and the keys in it are those of the document", function () {
    const view = createEditor(source);
    assert.equal(view.dom.querySelectorAll(".cm-editor").length, 0);

    const title = source.indexOf("Degenerations");
    view.dispatch({ selection: { anchor: title } });
    assert.equal(linesOf(cardOf(view))[1], "title: Degenerations of Enriques surfaces");

    view.dispatch(view.state.replaceSelection("KSBA "), { userEvent: "input.type" });
    assert.equal(linesOf(cardOf(view))[1], "title: KSBA Degenerations of Enriques surfaces");
    assert.equal(view.state.doc.line(2).text, "title: KSBA Degenerations of Enriques surfaces");
  });

  it("shows a fence while the caret is at it", function () {
    const view = createEditor(source, 3);
    assert.match(linesOf(cardOf(view))[0], /---/);
    assert.equal(cardOf(view).querySelector(".yaml-frontmatter-heading"), null);

    const closing = source.indexOf("\n---\n\n#") + 1;
    view.dispatch({ selection: { anchor: closing } });
    assert.equal(linesOf(cardOf(view)).at(-1), "---");
    assert.ok(cardOf(view).querySelector(".yaml-frontmatter-heading") !== null);
  });

  it("counts the properties again after an edit", function () {
    const view = createEditor(source);
    view.dispatch({ changes: { from: 4, insert: "lang: en\n" } });
    assert.equal(cardOf(view).querySelector(".yaml-frontmatter-count")?.textContent, "6");
  });

  it("marks malformed YAML and keeps the card", function () {
    const view = createEditor("---\ntitle: [unterminated\n---\n\nBody.");
    const card = cardOf(view);
    assert.match(linesOf(card)[1], /unterminated/);
    assert.equal(card.querySelector(".yaml-frontmatter-status")?.textContent, "Invalid YAML");
    assert.ok(card.querySelector(".yaml-frontmatter-invalid") !== null);
  });

  it("supports YAML sequences without flattening or inventing property rows", function () {
    const card = cardOf(createEditor("---\n- one\n- two\n---\n\nBody."));
    assert.equal(card.querySelector(".yaml-frontmatter-count")?.textContent, "YAML");
    assert.deepEqual(linesOf(card).slice(1), ["- one", "- two", ""]);
  });

  it("folds from its title, with the caret and the keyboard where they were", function () {
    const view = createEditor(source);
    view.focus();
    const press = pressTitle(cardOf(view));
    assert.equal(press.defaultPrevented, true);
    assert.equal(foldedRanges(view.state).size, 1);
    assert.equal(linesOf(cardOf(view)).length, 1);
    assert.equal(view.state.selection.main.head, source.length);
    assert.equal(document.activeElement, view.contentDOM);

    pressTitle(cardOf(view));
    assert.equal(foldedRanges(view.state).size, 0);
    assert.equal(linesOf(cardOf(view))[1], "title: Degenerations of Enriques surfaces");
    assert.equal(view.state.doc.toString(), source);
  });

  it("opens for a letter that is typed at a caret inside the folded card", function () {
    const title = source.indexOf("Degenerations");
    const view = createEditor(source, title);
    pressTitle(cardOf(view));
    assert.equal(foldedRanges(view.state).size, 1);
    assert.equal(view.state.selection.main.head, title);

    view.dispatch(view.state.replaceSelection("x"), { userEvent: "input.type" });
    assert.equal(foldedRanges(view.state).size, 0);
    assert.equal(linesOf(cardOf(view))[1], "title: xDegenerations of Enriques surfaces");
  });

  it("draws each metadata block of a document", function () {
    const view = createEditor("---\na: 1\n---\n\nText.\n\n---\nb: 1\nc: 2\n...\n\nEnd.");
    const cards = [...view.dom.querySelectorAll<HTMLElement>(".yaml-frontmatter-card")];
    assert.deepEqual(
      cards.map((card) => card.querySelector(".yaml-frontmatter-count")?.textContent),
      ["1", "2"],
    );
    assert.deepEqual(cards.map(linesOf)[1].slice(1), ["b: 1", "c: 2", ""]);
  });

  it("is part of preview mode and absent from raw mode in the production renderer aggregate", function () {
    const previewConfig = getDefaultConfig();
    previewConfig.renderingMode = "preview";
    const previewState = EditorState.create({
      doc: source,
      selection: { anchor: source.length },
      extensions: [
        markdownParser(),
        configField.init(() => previewConfig),
        renderers(previewConfig),
      ],
    });
    const preview = new EditorView({ state: previewState, parent: document.body });
    assert.ok(forceParsing(preview, source.length, 5000));
    views.push(preview);
    assert.ok(preview.dom.querySelector(".yaml-frontmatter-card") !== null);

    const rawConfig = getDefaultConfig();
    rawConfig.renderingMode = "raw";
    const rawState = EditorState.create({
      doc: source,
      selection: { anchor: source.length },
      extensions: [markdownParser(), configField.init(() => rawConfig), renderers(rawConfig)],
    });
    const raw = new EditorView({ state: rawState, parent: document.body });
    assert.ok(forceParsing(raw, source.length, 5000));
    views.push(raw);
    assert.equal(raw.dom.querySelector(".yaml-frontmatter-card"), null);
    assert.match(raw.dom.textContent ?? "", /title: Degenerations of Enriques surfaces/);
  });
});
