import type { ReferenceDefinition } from "./types";

/** The authored content of a reference target, without its label syntax. */
export function referenceExcerpt(
  definition: Pick<ReferenceDefinition, "family" | "sourceKind" | "previewSource">,
): string {
  const lines = definition.previewSource.split("\n");

  if (definition.sourceKind === "theorem-div") {
    const last = lines[lines.length - 1].trim().startsWith(":::") ? -1 : undefined;
    return lines.slice(1, last).join("\n").trim();
  }

  if (definition.family === "lst") {
    const last = lines[lines.length - 1].trim().startsWith("```") ? -1 : undefined;
    return lines.slice(1, last).join("\n").trim();
  }

  if (definition.family === "tbl") {
    return definition.previewSource.replace(/\s*\{#tbl[:-][^}]+\}\s*$/u, "").trim();
  }

  if (definition.sourceKind === "tex-label") {
    return definition.previewSource.trim();
  }

  const line = lines.join("\n");
  const brace = line.lastIndexOf("{");
  const clean = brace === -1 ? line : line.slice(0, brace);
  return clean
    .replace(/^#+\s*/, "")
    .replace(/^:\s*/, "")
    .trim();
}
