import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { markdownEditor } from "@dzack/pandoc-editor";
import {
  type EditorHost,
  editorHost,
  type FailureCause,
  type MathMode,
  type MenuItem,
  type MenuPosition,
  requireEditorHost,
} from "@dzack/pandoc-editor/host";
import { defaultEditorSettings } from "@dzack/pandoc-editor/settings";
import { setRenderingMode } from "@dzack/pandoc-editor/view-mode";
import { strict as assert } from "assert";
import { loadMathJaxMacros } from "source/app/util/load-mathjax-macros";
import { equationMenu } from "source/common/modules/markdown-editor/context-menu/equation-menu";
import { configField } from "source/common/modules/markdown-editor/util/configuration";
import { zettlrHost } from "source/common/modules/markdown-editor/zettlr-host";
import { initializeMathJax } from "source/common/util/mathtex-to-html";
import { dismissAllNotifications, notificationEntries } from "source/common/util/show-toast";
import { idlePeriod } from "./idle-period";
import { provideWindowConfig } from "./window-config-double";

interface RecordedCalls {
  drawn: { equation: string; mode: MathMode }[];
  prepared: { equation: string; mode: MathMode }[];
  menus: { position: MenuPosition; items: MenuItem[] }[];
  failures: { message: string; cause: FailureCause | undefined }[];
}

function recordingHost(): { host: EditorHost; calls: RecordedCalls } {
  const calls: RecordedCalls = { drawn: [], prepared: [], menus: [], failures: [] };
  const host: EditorHost = {
    ui: {
      translate: (message) => `<${message}>`,
      notify: () => undefined,
      reportError: (message, cause) => calls.failures.push({ message, cause }),
      formatDate: (timestamp) => new Date(timestamp).toISOString(),
      platform: "linux",
    },
    menus: {
      show(position, items) {
        calls.menus.push({ position, items });
        return () => undefined;
      },
    },
    math: {
      isTypeset: () => false,
      render(equation, element, mode) {
        calls.drawn.push({ equation, mode });
        element.textContent = `drawn ${equation}`;
      },
      toHTML: (equation) => `<b>${equation}</b>`,
      prepare: (equation, mode, _definitions, _urgency, done) => {
        calls.prepared.push({ equation, mode });
        const typeset = setTimeout(done);
        return () => clearTimeout(typeset);
      },
      capacity: 2,
      warmUp: [],
    },
  };
  return { host, calls };
}

describe("The services of the editor host", function () {
  const doc = "The square $x^2$ is here.\n\n$$\ny\n$$\n\nOutside.";
  const views: EditorView[] = [];

  function open(extensions: Parameters<typeof EditorState.create>[0]): EditorView {
    const view = new EditorView({
      state: EditorState.create({ doc, selection: { anchor: doc.length }, ...extensions }),
      parent: document.body,
    });
    views.push(view);
    return view;
  }

  before(async function () {
    this.timeout(30000);
    await initializeMathJax(await loadMathJaxMacros("test/fixtures/mathjax-macros.json"));
  });

  afterEach(function () {
    for (const view of views.splice(0)) {
      view.destroy();
    }
    dismissAllNotifications();
    document.body.replaceChildren();
  });

  it("draws each equation through the host that the editor is given", async function () {
    const { host, calls } = recordingHost();
    const settings = defaultEditorSettings();
    settings.display.previewModeShowSyntaxWhenCursorIsAdjacent = false;
    const view = open({
      extensions: markdownEditor({
        host,
        settings,
        view: { renderingMode: "preview", dark: false },
      }),
    });
    while (calls.drawn.length < 2) {
      await idlePeriod();
    }
    assert.deepEqual(calls.drawn, [
      { equation: "x^2", mode: "inline" },
      { equation: "\ny\n", mode: "display" },
    ]);
    assert.deepEqual(
      [...view.dom.querySelectorAll(".preview-math")].map((element) => element.textContent),
      ["drawn x^2", "drawn \ny\n"],
    );
  });

  it("draws no equation in raw mode, and draws them again in preview mode", function () {
    const view = open({
      extensions: markdownEditor({
        host: recordingHost().host,
        settings: defaultEditorSettings(),
        view: { renderingMode: "raw", dark: false },
      }),
    });
    const drawn = (): number => view.dom.querySelectorAll(".preview-math").length;
    assert.equal(drawn(), 0);
    setRenderingMode(view, "preview");
    assert.equal(drawn(), 2);
    setRenderingMode(view, "raw");
    assert.equal(drawn(), 0);
  });

  it("draws only the constructs that the settings switch on", function () {
    const settings = defaultEditorSettings();
    settings.display.renderMath = false;
    const { host, calls } = recordingHost();
    open({
      extensions: markdownEditor({
        host,
        settings,
        view: { renderingMode: "preview", dark: false },
      }),
    });
    assert.deepEqual(calls.drawn, []);
  });

  it("shows the menu of an equation through the host, in the words of the host", function () {
    const { host, calls } = recordingHost();
    const view = open({ extensions: [editorHost.of(host)] });
    equationMenu(view, "x^2", { x: 3, y: 4 }, doc.indexOf("$x^2$"));
    assert.equal(calls.menus.length, 1);
    assert.deepEqual(calls.menus[0].position, { x: 3, y: 4 });
    assert.deepEqual(
      calls.menus[0].items.map((item) => (item.type === "separator" ? "" : item.label)),
      ["<Copy equation code>"],
    );
  });

  it("refuses an editor without a host, and an editor with two hosts", function () {
    assert.throws(
      () => requireEditorHost(EditorState.create({ doc })),
      /requires the services of its host/u,
    );
    assert.throws(
      () =>
        EditorState.create({
          extensions: [editorHost.of(recordingHost().host), editorHost.of(recordingHost().host)],
        }).facet(editorHost),
      /two different hosts/u,
    );
  });

  it("gives the editors of Zettlr the host of Zettlr", function () {
    const state = EditorState.create({
      extensions: [editorHost.of(zettlrHost), configField],
    });
    assert.equal(requireEditorHost(state), zettlrHost);
  });

  it("answers each service of the Zettlr host", function () {
    provideWindowConfig({ appLang: "en-US" });
    assert.equal(zettlrHost.ui.translate("%s of %s documents", 2, "three"), "2 of three documents");
    assert.match(zettlrHost.ui.formatDate(Date.UTC(2026, 0, 15, 12)), /2026|26/u);
    assert.equal(zettlrHost.ui.platform, process.platform);

    zettlrHost.ui.notify("The figure is saved", "error");
    const entry = notificationEntries().at(-1);
    assert.equal(entry?.message, "The figure is saved");
    assert.equal(entry?.kind, "error");

    const element = document.createElement("span");
    zettlrHost.math.render("x^2", element, "display");
    assert.ok(element.querySelector('mjx-container[display="true"]') !== null);
    assert.match(zettlrHost.math.toHTML("x^2", "inline"), /^<mjx-container/u);
  });
});
