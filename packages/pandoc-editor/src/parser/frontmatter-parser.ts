/**
 * CodeMirror YAML-language mounting for YAML metadata nodes emitted by the
 * Pandoc Lezer fork. Markdown recognition lives in @lezer/markdown.
 */

import { yaml } from "@codemirror/lang-yaml";
import type { NestedLanguage } from "@lezer/markdown";

const yamlParser = yaml().language.parser;

export const yamlCodeParse: NestedLanguage = (node) => {
  if (node.type.name !== "YAMLFrontmatter") {
    return null;
  }
  return { parser: yamlParser, overlay: (child) => child.type.name === "CodeText" };
};
