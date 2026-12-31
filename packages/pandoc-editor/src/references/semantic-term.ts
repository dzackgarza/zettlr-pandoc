import { language } from "./generated/authoring";
import { THEOREM_CLASS_TO_PREFIX } from "./pandoc-quick-reference";

const { prefix, classes, named, plain } = language.terms;
const namedForm = new RegExp(named, "u");
const plainForm = new RegExp(plain, "u");
const defining = new Set<string>(
  language.theorems
    .filter((row) => classes.some((c) => c === row.divClass))
    .map((row) => row.prefix),
);

export function semanticTerm(raw: string) {
  const id =
    raw.startsWith("@{") && raw.endsWith("}")
      ? raw.slice(2, -1)
      : raw.startsWith("@")
        ? raw.slice(1)
        : raw;
  if (!id.startsWith(prefix)) return undefined;
  const [owner, selector = ""] = id.slice(prefix.length).split("/");
  if (!owner || /[\s{}]/u.test(id) || id.endsWith("/") || id.split("/").length > 2)
    return undefined;
  return { id, owner, selector, ownerOffset: raw.indexOf(id) + prefix.length };
}

export function declaredTerms(names: string[], value: string | undefined) {
  if (!value || !names.some((name) => defining.has(THEOREM_CLASS_TO_PREFIX[name])))
    return undefined;
  const results: Array<{ selector: string; display: string }> = [];
  for (const part of value.split(";")) {
    const text = part.trim().replace(/\s+/gu, " ");
    if (!text) continue;
    const match = namedForm.exec(text);
    const display = match?.[2] ?? text;
    if (results.length === 0) results.push({ selector: "", display });
    const selector =
      match?.[1] ?? (plainForm.test(text) ? text.toLowerCase().replaceAll(" ", "-") : "");
    if (selector && !results.some((r) => r.selector === selector && r.display === display)) {
      results.push({ selector, display });
    }
  }
  return results;
}
