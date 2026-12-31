/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        The place of an annotation in a text
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The range and the line numbers of an annotation. The main
 *                  process reads them in the text that it holds, a window in
 *                  the text that its editor shows.
 *
 * END HEADER
 */

import type { Text } from "@codemirror/state";
import type { AnnotationLines } from "@dts/common/document-collaboration";
import type { SourceRange } from "@dzack/pandoc-editor/references/types";
import type { TextAnnotation } from "@dzack/pandoc-editor/types/annotation-domain";

/** The range of an annotation in its text; undefined without a place there. */
export function annotationRange({ anchor }: TextAnnotation): SourceRange | undefined {
  if (anchor.state === "range") {
    return { from: anchor.from, to: anchor.to };
  }
  return anchor.state === "point" ? { from: anchor.at, to: anchor.at } : undefined;
}

/** The lines of an annotation in its text; undefined without a place there. */
export function annotationLines(
  text: Text,
  annotation: TextAnnotation,
): AnnotationLines | undefined {
  const range = annotationRange(annotation);
  const lineOf = (position: number): number => text.lineAt(Math.min(position, text.length)).number;
  return range === undefined ? undefined : { from: lineOf(range.from), to: lineOf(range.to) };
}

/** The lines of each annotation that has a place in its text, by annotation id. */
export function annotationLinesById(
  text: Text,
  annotations: readonly TextAnnotation[],
): Record<string, AnnotationLines> {
  const linesById: Record<string, AnnotationLines> = {};
  for (const annotation of annotations) {
    const lines = annotationLines(text, annotation);
    if (lines !== undefined) {
      linesById[annotation.annotationId] = lines;
    }
  }
  return linesById;
}
