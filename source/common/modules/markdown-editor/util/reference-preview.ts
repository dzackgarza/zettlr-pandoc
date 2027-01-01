import { trans } from "@common/i18n-renderer";
import { documentCitationDatabase } from "@common/util/document-citation-database";
import { reportError } from "@common/util/error-reporting";
import { imageSourceUri } from "@common/util/image-source-uri";
import { mathJaxToHTML } from "@common/util/mathtex-to-html";
import { citationsOf } from "@common/util/rendered-citations";
import { md2html } from "@dzack/pandoc-editor/markdown-utils/markdown-to-html";
import { referenceExcerpt } from "@dzack/pandoc-editor/references/reference-excerpt";
import type { ReferenceDefinition } from "@dzack/pandoc-editor/references/types";
import { pathDirname } from "@dzack/pandoc-editor/util/renderer-path-polyfill";
import { setSanitizedHTML } from "@dzack/pandoc-editor/util/sanitize-html";
import { TexCommands, texDefinitionsIn } from "@dzack/pandoc-editor/util/tex-commands";
import { unrenderedPreviewHtml } from "@dzack/pandoc-editor/util/unrendered-preview";
import { showPreviewHtml } from "./image-files";

/**
 * Render the same bounded Markdown excerpt used by reference hovers. Its
 * citations use the bibliography of the document that defines the target
 * (#198), and its images resolve from the folder of that document.
 */
export function renderReferencePreview(
  target: HTMLElement,
  definition: Pick<
    ReferenceDefinition,
    "family" | "sourceKind" | "previewSource" | "documentPath" | "texDefinitions"
  >,
  zknLinkFormat: "link|title" | "title|link",
): void {
  renderReferenceExcerpt(
    target,
    referenceExcerpt(definition),
    definition.documentPath,
    zknLinkFormat,
    definition.texDefinitions,
  );
}

/** The same for an excerpt that is read already. */
export function renderReferenceExcerpt(
  target: HTMLElement,
  source: string,
  documentPath: string,
  zknLinkFormat: "link|title" | "title|link",
  texDefinitions = "",
): void {
  target.textContent = source;
  documentCitationDatabase(documentPath)
    .then(
      async (library) =>
        await md2html(source, {
          zknLinkFormat,
          onCitation: citationsOf(library),
          mathToHTML: mathJaxToHTML,
          texCommands: new TexCommands(texDefinitionsIn(texDefinitions)),
          onImageSrc: (src) => imageSourceUri(src, pathDirname(documentPath)),
        }),
    )
    .then(
      (html) => showPreviewHtml(target, html),
      (failure: Error) => {
        reportError("Could not render the reference excerpt", failure);
        setSanitizedHTML(target, unrenderedPreviewHtml(source, failure, trans), "document");
      },
    );
}
