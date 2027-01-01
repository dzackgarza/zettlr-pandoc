import { MathJaxNewcmFont } from "@mathjax/mathjax-newcm-font/cjs/chtml.js";
import { browserAdaptor } from "@mathjax/src/cjs/adaptors/browserAdaptor.js";
import { HandlerType } from "@mathjax/src/cjs/input/tex/HandlerTypes.js";
import type { TeX } from "@mathjax/src/cjs/input/tex.js";

import {
  createTypesetter,
  type MathJaxDisplay,
  type MathJaxMacros,
  type Typeset,
  tableKeys,
  texInput,
} from "./mathjax-typesetter";
import type { TypesetUrgency } from "./typeset-protocol";
import { TypesettingWorker } from "./typesetting-worker";

/** The typesetter of the window, for a caller that needs the HTML at once. */
let typesetInWindow: Typeset | undefined;
let startWorker: (() => TypesettingWorker) | undefined;
let worker: TypesettingWorker | undefined;

/**
 * The typeset equations that the window keeps, as text. Every collection of
 * garbage goes through all elements that the window keeps, also through those
 * that no page shows, and no key is answered meanwhile.
 */
export const TYPESET_CAPACITY = 2048;
const browserRenderCache = new Map<string, string>();

function keep(key: string, html: string): void {
  browserRenderCache.delete(key);
  browserRenderCache.set(key, html);
  if (browserRenderCache.size > TYPESET_CAPACITY) {
    const oldest = browserRenderCache.keys().next().value;
    if (oldest !== undefined) {
      browserRenderCache.delete(oldest);
    }
  }
}

/** The HTML of an equation that was typeset, which is now the last one used. */
function kept(key: string): string | undefined {
  const html = browserRenderCache.get(key);
  if (html !== undefined) {
    keep(key, html);
  }
  return html;
}

function browserRenderCacheKey(
  equation: string,
  display: MathJaxDisplay,
  definitions: string,
): string {
  return [display, definitions, equation].join("\0");
}

let initializing: Promise<void> | undefined;

export interface MathJaxCompletionCatalogue {
  commands: readonly string[];
  environments: readonly string[];
}

let completionCatalogue: MathJaxCompletionCatalogue = {
  commands: [],
  environments: [],
};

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

export function buildMathJaxCompletionCatalogue(macros: MathJaxMacros): MathJaxCompletionCatalogue {
  return buildCompletionCatalogue(texInput(macros));
}

export function mathJaxCompletionCatalogue(): MathJaxCompletionCatalogue {
  return completionCatalogue;
}

export function initializeMathJax(macros: MathJaxMacros): Promise<void> {
  if (initializing !== undefined) {
    return initializing;
  }

  const tex = texInput<HTMLElement, Text, Document>(macros);
  completionCatalogue = buildCompletionCatalogue(tex);
  const fontURL = new URL("../mathjax", document.baseURI).href;
  startWorker = () => new TypesettingWorker(macros, fontURL, keep);
  initializing = createTypesetter(browserAdaptor(), document, tex, fontURL).then((created) => {
    typesetInWindow = created;
  });

  return initializing;
}

export function mathJaxToHTML(equation: string, display: MathJaxDisplay, definitions = ""): string {
  if (typesetInWindow === undefined) {
    throw new Error("MathJax must be initialized before rendering");
  }

  const key = browserRenderCacheKey(equation, display, definitions);
  const html = kept(key) ?? typesetInWindow(equation, display, definitions);
  keep(key, html);
  return html;
}

/**
 * Typesets an equation beside the window, and calls `done` when it is at hand
 * or when only the window can typeset it. Returns a function that says that
 * nobody waits for it any more.
 */
export function prepareEquation(
  equation: string,
  display: MathJaxDisplay,
  definitions: string,
  urgency: TypesetUrgency,
  done: () => void,
): () => void {
  const key = browserRenderCacheKey(equation, display, definitions);
  if (kept(key) !== undefined) {
    done();
    return () => {};
  }
  if (startWorker === undefined) {
    throw new Error("MathJax must be initialized before rendering");
  }
  worker ??= startWorker();
  return worker.typeset(key, { equation, display, definitions }, urgency, done);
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

/**
 * The browser reads a font file when the page shows the first character of it.
 * These pieces of work have the files read before.
 */
export const mathJaxWarmUp: ReadonlyArray<() => void> = OrdinaryFaces.families.map(
  (family) => () => {
    void document.fonts.load(`1em ${family}`);
  },
);
