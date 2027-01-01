import { browserAdaptor } from "@mathjax/src/cjs/adaptors/browserAdaptor.js";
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
import { type MathDocument } from "@mathjax/src/cjs/core/MathDocument.js";
import { type MmlNode } from "@mathjax/src/cjs/core/MmlTree/MmlNode.js";
import { HTMLDocument } from "@mathjax/src/cjs/handlers/html/HTMLDocument.js";
import { HandlerType } from "@mathjax/src/cjs/input/tex/HandlerTypes.js";
import { NewcommandTables } from "@mathjax/src/cjs/input/tex/newcommand/NewcommandUtil.js";
import { AbstractParseMap } from "@mathjax/src/cjs/input/tex/TokenMap.js";

import { documentCommandsPackage } from "./mathjax-document-commands";
import "./mathjax-newcm-dynamic";

MathJaxNewcmFont.addExtension({
  ...MathJaxMhchemFontExtension,
  fontURL: new URL("../mathjax", document.baseURI).href,
});

type BrowserDocument = MathDocument<HTMLElement, Text, Document>;

let browserRenderer: BrowserDocument | undefined;
let browserInput: TeX<HTMLElement, Text, Document> | undefined;
let browserAdaptorInstance: ReturnType<typeof browserAdaptor> | undefined;

type MathJaxDisplay = "inline" | "display";

/**
 * The typeset equations that the window keeps, as text. Every collection of
 * garbage goes through all elements that the window keeps, also through those
 * that no page shows, and no key is answered meanwhile.
 */
export const TYPESET_CAPACITY = 2048;
const browserRenderCache = new Map<string, string>();

/**
 * MathJax keeps the commands that a formula defines in these tables, for every
 * formula after it. Here a formula has the commands of its own document only.
 */
function forgetDefinitions(tex: TeX<HTMLElement, Text, Document>): void {
  for (const name of Object.values(NewcommandTables)) {
    const table = tex.parseOptions.handlers.retrieve(name);
    for (const key of tableKeys(table)) {
      (table as AbstractParseMap<unknown>).remove(key);
    }
  }
}

function browserRenderCacheKey(
  equation: string,
  display: MathJaxDisplay,
  definitions: string,
): string {
  return [display, definitions, equation].join("\0");
}

mathjax.asyncLoad = () => Promise.resolve();

let initialized = false;
let initializing: Promise<void> | undefined;

export interface MathJaxCompletionCatalogue {
  commands: readonly string[];
  environments: readonly string[];
}

let completionCatalogue: MathJaxCompletionCatalogue = {
  commands: [],
  environments: [],
};

/** The names in a table of the TeX parser. */
function tableKeys(table: unknown): string[] {
  const entries: unknown =
    table instanceof AbstractParseMap ? Reflect.get(table, "map") : undefined;
  return entries instanceof Map ? [...entries.keys()].filter((key) => typeof key === "string") : [];
}

function mapKeysForHandler<N, T, D>(tex: TeX<N, T, D>, handlerType: HandlerType): string[] {
  const handler = tex.parseOptions.handlers.get(handlerType);
  if (handler === undefined) {
    return [];
  }

  const keys: string[] = [];
  for (const mapName of handler.toString().split(", ").filter(Boolean)) {
    keys.push(...tableKeys(handler.retrieve(mapName)));
  }
  return keys;
}

function buildCompletionCatalogue<N, T, D>(tex: TeX<N, T, D>): MathJaxCompletionCatalogue {
  const commands = new Set<string>();
  for (const key of [
    ...mapKeysForHandler(tex, HandlerType.MACRO),
    ...mapKeysForHandler(tex, HandlerType.DELIMITER),
  ]) {
    const bare = key.startsWith("\\") ? key.slice(1) : key;
    if (/^[A-Za-z@]+$/u.test(bare)) {
      commands.add(`\\${bare}`);
    }
  }

  const environments = new Set<string>();
  for (const key of mapKeysForHandler(tex, HandlerType.ENVIRONMENT)) {
    if (/^[A-Za-z@*]+$/u.test(key)) {
      environments.add(key);
    }
  }

  return {
    commands: [...commands].sort((a, b) => a.localeCompare(b)),
    environments: [...environments].sort((a, b) => a.localeCompare(b)),
  };
}

function texInput<N, T, D>(macros: Record<string, MathJaxMacro>): TeX<N, T, D> {
  return new TeX<N, T, D>({ packages: [...mathJaxPackages, documentCommandsPackage], macros });
}

export function buildMathJaxCompletionCatalogue(
  macros: Record<string, MathJaxMacro>,
): MathJaxCompletionCatalogue {
  return buildCompletionCatalogue(texInput(macros));
}

export function mathJaxCompletionCatalogue(): MathJaxCompletionCatalogue {
  return completionCatalogue;
}

export function initializeMathJax(macros: Record<string, MathJaxMacro>): Promise<void> {
  if (initializing !== undefined) {
    return initializing;
  }

  const tex = texInput<HTMLElement, Text, Document>(macros);
  browserInput = tex;
  completionCatalogue = buildCompletionCatalogue(tex);

  browserAdaptorInstance = browserAdaptor();
  const chtml = new CHTML<HTMLElement, Text, Document>({
    fontData: MathJaxNewcmFont,
    fontURL: new URL("../mathjax", document.baseURI).href,
    dynamicPrefix: "",
    adaptiveCSS: false,
    displayOverflow: "scroll",
  });
  browserRenderer = new HTMLDocument(document, browserAdaptorInstance, {
    InputJax: tex,
    OutputJax: chtml,
  });
  initializing = chtml.font.loadDynamicFiles().then(() => {
    browserRenderer?.updateDocument();
    initialized = true;
  });

  return initializing;
}

function isMmlNode(node: HTMLElement | MmlNode): node is MmlNode {
  return "isToken" in node;
}

export function mathJaxToHTML(equation: string, display: MathJaxDisplay, definitions = ""): string {
  if (
    !initialized ||
    browserRenderer === undefined ||
    browserInput === undefined ||
    browserAdaptorInstance === undefined
  ) {
    throw new Error("MathJax must be initialized before rendering");
  }

  const key = browserRenderCacheKey(equation, display, definitions);
  const cached = browserRenderCache.get(key);
  if (cached !== undefined) {
    browserRenderCache.delete(key);
    browserRenderCache.set(key, cached);
    return cached;
  }

  const source = definitions === "" ? equation : `${definitions}\n${equation}`;
  const node = browserRenderer.convert(source, { display: display === "display" });
  forgetDefinitions(browserInput);
  if (isMmlNode(node)) {
    throw new Error("MathJax did not produce HTML");
  }
  browserRenderer.updateDocument();
  const html = browserAdaptorInstance.outerHTML(node);
  browserRenderCache.set(key, html);
  if (browserRenderCache.size > TYPESET_CAPACITY) {
    const oldest = browserRenderCache.keys().next().value;
    if (oldest !== undefined) {
      browserRenderCache.delete(oldest);
    }
  }
  return html;
}

/** Typesets an equation that no view shows yet. */
export function prepareEquation(equation: string, display: MathJaxDisplay, definitions = ""): void {
  mathJaxToHTML(equation, display, definitions);
}

/** The equation was typeset before, and `mathJaxToElem` only shows the result. */
export function isTypeset(equation: string, display: MathJaxDisplay, definitions = ""): boolean {
  return browserRenderCache.has(browserRenderCacheKey(equation, display, definitions));
}

/**
 * Draws an equation in an element. `definitions` is the TeX of the commands of
 * its document that the equation uses.
 */
export function mathJaxToElem(
  equation: string,
  element: HTMLElement,
  display: MathJaxDisplay,
  definitions = "",
): void {
  element.innerHTML = mathJaxToHTML(equation, display, definitions);
}

/** The font with the files that hold the characters of ordinary equations. */
class OrdinaryFaces extends MathJaxNewcmFont {
  static get families(): string[] {
    return Object.values<Record<string, string>>(OrdinaryFaces.defaultFonts).map(
      (face) => face["font-family"],
    );
  }
}

const TYPICAL_EQUATIONS = [
  "x_i^2 + \\frac{1}{2} \\leq \\alpha'",
  "\\sum_{i=0}^n a_i = \\int_0^1 f(x)\\,dx",
  "\\left( \\sqrt{x} \\right) \\otimes \\overline{y} \\to \\hat{z}",
  "\\mathbb{R} \\subset \\mathcal{O}_X, \\operatorname{Hom}(A, B) \\text{ and } \\mathfrak{g}",
  "\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}",
  "\\begin{aligned} a &= b \\\\ &\\xrightarrow{f} c \\end{aligned}",
];

/**
 * The pieces of work that only a first equation needs. The browser reads a
 * font file when the page shows the first character of it, and compiles a
 * function of MathJax when it is called for the first time.
 */
export const mathJaxWarmUp: ReadonlyArray<() => void> = [
  ...OrdinaryFaces.families.map((family) => () => {
    void document.fonts.load(`1em ${family}`);
  }),
  ...TYPICAL_EQUATIONS.flatMap((equation) => [
    () => prepareEquation(equation, "inline"),
    () => prepareEquation(equation, "display"),
  ]),
];
