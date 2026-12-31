/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        documentCommandsPackage
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     A MathJax package for the ways to define a command that
 *                  LaTeX has and the MathJax package `newcommand` has not:
 *                  the starred declarers, `\providecommand`,
 *                  `\DeclareRobustCommand`, the other forms of `\def` and the
 *                  document commands of the LaTeX kernel.
 *
 * END HEADER
 */

import { Configuration } from "@mathjax/src/cjs/input/tex/Configuration.js";
import { ConfigurationType, HandlerType } from "@mathjax/src/cjs/input/tex/HandlerTypes.js";
import NewcommandMethods from "@mathjax/src/cjs/input/tex/newcommand/NewcommandMethods.js";
import { NewcommandUtil } from "@mathjax/src/cjs/input/tex/newcommand/NewcommandUtil.js";
import TexError from "@mathjax/src/cjs/input/tex/TexError.js";
import type TexParser from "@mathjax/src/cjs/input/tex/TexParser.js";
import { CommandMap } from "@mathjax/src/cjs/input/tex/TokenMap.js";
import type { ParseMethod } from "@mathjax/src/cjs/input/tex/Types.js";

const PACKAGE = "document-commands";
const MACROS = "document-commands-macros";

/** MathJax gives a macro method the name of the command, and other methods other things. */
function commandMethod(method: (parser: TexParser, name: string) => void): ParseMethod {
  return (parser, name) => {
    if (typeof name !== "string") {
      throw new TypeError("A command of MathJax has a name");
    }
    method(parser, name);
  };
}

/** The star forbids a paragraph in an argument, which a formula has never. */
const define = commandMethod((parser, name) => {
  parser.GetStar();
  NewcommandMethods.NewCommand(parser, name);
});

const provide = commandMethod((parser, name) => {
  parser.GetStar();
  const start = parser.i;
  const command = NewcommandUtil.GetCsNameArgument(parser, name);
  if (parser.configuration.handlers.get(HandlerType.MACRO).applicable(command) === null) {
    parser.i = start;
    NewcommandMethods.NewCommand(parser, name);
    return;
  }
  NewcommandUtil.GetArgCount(parser, name);
  parser.GetBrackets(name);
  parser.GetArgument(name);
  parser.Push(parser.itemFactory.create("null"));
});

/**
 * `\NewDocumentCommand{\x}{O{a} m m}{…}`: MathJax has commands with an
 * optional first argument and mandatory ones after it.
 */
const defineDocumentCommand = commandMethod((parser, name) => {
  const command = NewcommandUtil.GetCsNameArgument(parser, name);
  const specification = parser.GetArgument(name).trim();
  const body = parser.GetArgument(name);
  const found = /^(?:(o)|O\s*\{(.*)\})?\s*((?:\+?m\s*)*)$/su.exec(specification);
  if (found === null) {
    throw new TexError(
      "UnknownArguments",
      "MathJax cannot read the arguments %1 of %2",
      specification,
      `\\${command}`,
    );
  }
  const [, absent, usual, mandatory] = found;
  const optional = absent === undefined ? usual : "";
  const count = (mandatory.match(/m/gu) ?? []).length + (optional === undefined ? 0 : 1);
  NewcommandUtil.addMacro(parser, command, NewcommandMethods.Macro, [body, count, optional]);
  parser.Push(parser.itemFactory.create("null"));
});

new CommandMap(MACROS, {
  newcommand: define,
  renewcommand: define,
  providecommand: provide,
  DeclareRobustCommand: define,
  gdef: NewcommandMethods.MacroDef,
  edef: NewcommandMethods.MacroDef,
  xdef: NewcommandMethods.MacroDef,
  NewDocumentCommand: defineDocumentCommand,
  RenewDocumentCommand: defineDocumentCommand,
  ProvideDocumentCommand: defineDocumentCommand,
  DeclareDocumentCommand: defineDocumentCommand,
});

Configuration.create(PACKAGE, {
  [ConfigurationType.HANDLER]: { [HandlerType.MACRO]: [MACROS] },
  // Before the package `newcommand`, whose `\newcommand` reads no star.
  [ConfigurationType.PRIORITY]: 4,
});

export const documentCommandsPackage = PACKAGE;
