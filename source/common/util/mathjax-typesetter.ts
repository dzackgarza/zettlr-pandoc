/**
 * MathJax as the app configures it, over any document: that of a window, or
 * the plain data of a worker that has none (`typeset.worker.ts`). One equation
 * has the same HTML in both.
 */

import { TeX } from "@mathjax/src/cjs/input/tex.js";
import { mathjax } from "@mathjax/src/cjs/mathjax.js";
import { CHTML } from "@mathjax/src/cjs/output/chtml.js";
import "@mathjax/src/cjs/input/tex/ams/AmsConfiguration.js";
import "@mathjax/src/cjs/input/tex/boldsymbol/BoldsymbolConfiguration.js";
import "@mathjax/src/cjs/input/tex/configmacros/ConfigMacrosConfiguration.js";
import "@mathjax/src/cjs/input/tex/mathtools/MathtoolsConfiguration.js";
import "@mathjax/src/cjs/input/tex/mhchem/MhchemConfiguration.js";
import "@mathjax/src/cjs/input/tex/newcommand/NewcommandConfiguration.js";
import "@mathjax/src/cjs/input/tex/noundefined/NoUndefinedConfiguration.js";
import { type MathJaxMacro, mathJaxPackages } from "@dzack/tikz-render/mathjax-config";
import { MathJaxMhchemFontExtension } from "@mathjax/mathjax-mhchem-font-extension/cjs/chtml.js";
import { MathJaxNewcmFont } from "@mathjax/mathjax-newcm-font/cjs/chtml.js";
import { type DOMAdaptor } from "@mathjax/src/cjs/core/DOMAdaptor.js";
import { type MmlNode } from "@mathjax/src/cjs/core/MmlTree/MmlNode.js";
import { HTMLDocument } from "@mathjax/src/cjs/handlers/html/HTMLDocument.js";
import { NewcommandTables } from "@mathjax/src/cjs/input/tex/newcommand/NewcommandUtil.js";
import { AbstractParseMap } from "@mathjax/src/cjs/input/tex/TokenMap.js";

import { documentCommandsPackage } from "./mathjax-document-commands";
import "./mathjax-newcm-dynamic";

export type MathJaxDisplay = "inline" | "display";
export type MathJaxMacros = Record<string, MathJaxMacro>;

mathjax.asyncLoad = () => Promise.resolve();

/** The names in a table of the TeX parser. */
export function tableKeys(table: unknown): string[] {
  const entries: unknown =
    table instanceof AbstractParseMap ? Reflect.get(table, "map") : undefined;
  return entries instanceof Map ? [...entries.keys()].filter((key) => typeof key === "string") : [];
}

export function texInput<N, T, D>(macros: MathJaxMacros): TeX<N, T, D> {
  return new TeX<N, T, D>({ packages: [...mathJaxPackages, documentCommandsPackage], macros });
}

/**
 * MathJax keeps the commands that a formula defines in these tables, for every
 * formula after it. Here a formula has the commands of its own document only.
 */
function forgetDefinitions<N, T, D>(tex: TeX<N, T, D>): void {
  for (const name of Object.values(NewcommandTables)) {
    const table = tex.parseOptions.handlers.retrieve(name);
    for (const key of tableKeys(table)) {
      (table as AbstractParseMap<unknown>).remove(key);
    }
  }
}

function isMmlNode<N extends object>(node: N | MmlNode): node is MmlNode {
  return "isToken" in node;
}

/**
 * `definitions` is the TeX of the commands of its document that the equation
 * uses.
 */
export type Typeset = (equation: string, display: MathJaxDisplay, definitions: string) => string;

/** `fontURL` is the folder of the font files that the style sheet names. */
export async function createTypesetter<N extends object, T, D>(
  adaptor: DOMAdaptor<N, T, D>,
  page: D,
  input: TeX<N, T, D>,
  fontURL: string,
): Promise<Typeset> {
  MathJaxNewcmFont.addExtension({ ...MathJaxMhchemFontExtension, fontURL });
  const chtml = new CHTML<N, T, D>({
    fontData: MathJaxNewcmFont,
    fontURL,
    dynamicPrefix: "",
    adaptiveCSS: false,
    displayOverflow: "scroll",
  });
  const renderer = new HTMLDocument<N, T, D>(page, adaptor, {
    InputJax: input,
    OutputJax: chtml,
  });
  await chtml.font.loadDynamicFiles();
  renderer.updateDocument();

  return (equation, display, definitions) => {
    const source = definitions === "" ? equation : `${definitions}\n${equation}`;
    const node = renderer.convert(source, { display: display === "display" });
    forgetDefinitions(input);
    if (isMmlNode(node)) {
      throw new Error("MathJax did not produce HTML");
    }
    return adaptor.outerHTML(node);
  };
}
