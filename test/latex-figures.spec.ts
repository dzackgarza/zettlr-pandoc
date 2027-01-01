import { rawTikzBlocks } from "@dzack/pandoc-editor/tikz/source-block";
import type { LatexFigurePart } from "@dzack/pandoc-editor/util/latex-figures";
import { latexFigureOf } from "@dzack/pandoc-editor/util/latex-figures";
import { strict as assert } from "assert";

const PICTURE = "\\begin{tikzpicture}\n\\draw (0,0) -- (1,0);\n\\end{tikzpicture}";

/** The parts as a short text, each with the source that it names. */
function outline(source: string): unknown[] | undefined {
  const describePart = (part: LatexFigurePart): unknown => {
    const text = source.slice(part.from, part.to);
    switch (part.kind) {
      case "group":
        return { group: part.width ?? null, parts: part.parts.map(describePart) };
      case "drawing":
        return {
          [part.isBare ? "bare" : "boxed"]: text,
          ...(part.setup.length === 0
            ? {}
            : { setup: part.setup.map(({ from, to }) => source.slice(from, to)) }),
        };
      case "image": {
        const { kind: _kind, from: _from, to: _to, ...image } = part;
        return image;
      }
      case "label":
        return { label: part.name };
      case "row":
        return "row";
      default:
        return { [part.kind]: text };
    }
  };
  return latexFigureOf(source)?.map(describePart);
}

describe("The parts of a LaTeX figure", function () {
  it("reads a picture with its caption and its label", function () {
    const source = `\\begin{figure}[H]\n\\centering\n${PICTURE}\n\\caption{A line $x$.}\n\\label{fig:line}\n\\end{figure}`;
    assert.deepEqual(outline(source), [
      {
        group: null,
        parts: [{ bare: PICTURE }, { caption: "A line $x$." }, { label: "fig:line" }],
      },
    ]);
  });

  it("reads the options of an image", function () {
    const image = (command: string): unknown =>
      (outline(`\\begin{figure}\n${command}\n\\end{figure}`)?.[0] as { parts: unknown[] }).parts[0];
    assert.deepEqual(image("\\includegraphics[width=0.5\\textwidth]{a.png}"), {
      file: "a.png",
      width: "50%",
      keepsRatio: false,
    });
    assert.deepEqual(
      image("\\includegraphics[width=\\linewidth, height=4cm, keepaspectratio]{a.jpg}"),
      {
        file: "a.jpg",
        width: "100%",
        height: "4cm",
        keepsRatio: true,
      },
    );
    assert.deepEqual(image("\\includegraphics[scale=.5]{a.svg}"), {
      file: "a.svg",
      scale: 0.5,
      keepsRatio: false,
    });
    // TeX draws what the browser cannot: other files and other options.
    for (const command of [
      "\\includegraphics{a.pdf}",
      "\\includegraphics[angle=90]{a.png}",
      "\\includegraphics{\\figures/a.png}",
    ]) {
      assert.deepEqual(image(command), { boxed: command });
    }
  });

  it("reads subfigures, rows and boxes", function () {
    const box = `\\resizebox{\\linewidth}{!}{%\n${PICTURE}}`;
    const source = [
      "\\begin{figure}",
      "  \\begin{subfigure}[b]{0.45\\textwidth}",
      `    ${box}`,
      "    \\caption{Left}",
      "  \\end{subfigure}\\hfill",
      "  \\begin{subfigure}{.45\\textwidth}",
      "    \\includegraphics[width=\\textwidth]{right.png}",
      "    \\caption{Right}\\label{fig:right}",
      "  \\end{subfigure}",
      "",
      `  \\subfloat[Below]{${PICTURE}}`,
      "  % \\end{figure} in a comment",
      "  \\caption{Both}",
      "\\end{figure}",
    ].join("\n");
    assert.deepEqual(outline(source), [
      {
        group: null,
        parts: [
          { group: "45%", parts: [{ boxed: box }, { caption: "Left" }] },
          {
            group: "45%",
            parts: [
              { file: "right.png", width: "100%", keepsRatio: false },
              { caption: "Right" },
              { label: "fig:right" },
            ],
          },
          "row",
          { group: null, parts: [{ bare: PICTURE }, { caption: "Below" }] },
          { caption: "Both" },
        ],
      },
    ]);
  });

  it("gives a picture what the figure sets before it", function () {
    const style = "\\tikzset{every node/.style={red}}";
    const macro = "\\newcommand{\\e}[1]{e_{#1}}";
    const source = `\\begin{center}\n${style}\n${PICTURE}\n${macro}\n${PICTURE}\n\\end{center}`;
    assert.deepEqual(outline(source), [
      {
        group: null,
        parts: [
          { bare: PICTURE, setup: [style] },
          { bare: PICTURE, setup: [style, macro] },
        ],
      },
    ]);
  });

  it("gives a picture the width of the group around it, on the lines of the document", function () {
    const picture = "\\begin{tikzpicture}\n\\draw (0,0) -- (\\textwidth,0);\n\\end{tikzpicture}";
    const source = `\\begin{minipage}{0.5\\textwidth}\n${picture}\n\\end{minipage}`;
    const at = source.indexOf(picture);
    const lines = source.split("\n").map((line, index, all) => {
      const from = all.slice(0, index).join("\n").length + (index === 0 ? 0 : 1);
      return { from, to: from + line.length };
    });
    const none = { usedBy: () => "", all: () => "" };
    const [block] = rawTikzBlocks(
      { from: 0, to: source.length, source, sourceLineRanges: lines },
      none,
    );
    assert.equal(block.kind, "fence");
    assert.match(block.source, /^\\setlength\{\\textwidth\}\{0\.5\\textwidth\}/u);
    assert.ok(block.source.endsWith(` ${picture}`));
    assert.deepEqual(block.sourceLineRanges, lines.slice(1, 4));
    assert.deepEqual(block.authored, { from: at, to: at + picture.length, language: "tikz" });
  });

  it("keeps every other text of the figure", function () {
    const source = `\\begin{figure}\nBefore \\emph{this}:\n${PICTURE}\nand after.\n\\end{figure}`;
    assert.deepEqual(outline(source), [
      {
        group: null,
        parts: [{ text: "Before \\emph{this}:" }, { bare: PICTURE }, { text: "and after." }],
      },
    ]);
  });

  it("leaves a block without a picture, or that is not one figure, alone", function () {
    assert.equal(outline("\\begin{figure}\nText\n\\caption{None}\n\\end{figure}"), undefined);
    assert.equal(outline(`\\begin{theorem}\n${PICTURE}\n\\end{theorem}`), undefined);
    assert.equal(outline("\\begin{figure}\n\\includegraphics{a.png}"), undefined);
  });
});
