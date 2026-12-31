/**
 * The functions of `@codemirror/language` that a renderer, a plugin or a state
 * field uses. The two that parse past the viewport while the caller waits,
 * `ensureSyntaxTree` and `forceParsing`, are absent: an update works with the
 * tree that exists, and a value of the whole document comes from the language
 * server (#262). A command that the author starts may import them from
 * `@codemirror/language`; the bundle of a window refuses that import elsewhere
 * in the editor (webpack.renderer.config.js).
 */
export {
  bracketMatching,
  codeFolding,
  defaultHighlightStyle,
  foldAll,
  foldable,
  foldCode,
  foldEffect,
  foldedRanges,
  foldNodeProp,
  foldService,
  foldState,
  HighlightStyle,
  indentNodeProp,
  indentOnInput,
  indentUnit,
  type Language,
  LanguageDescription,
  LanguageSupport,
  LRLanguage,
  language,
  StreamLanguage,
  type StreamParser,
  type StringStream,
  syntaxHighlighting,
  syntaxTree,
  syntaxTreeAvailable,
  unfoldAll,
  unfoldCode,
  unfoldEffect,
} from "@codemirror/language";
