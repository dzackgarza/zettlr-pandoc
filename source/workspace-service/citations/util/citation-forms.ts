import { existsSync, readFileSync } from "node:fs";
import { z } from "zod";

// Pandoc owns the syntax, bibliography key and link text. Load once, before
// any synchronous IPC render. Ordinary installations need no custom forms.
const catalog = z.array(
  z.object({
    pattern: z.string().transform((pattern) => new RegExp(pattern, "u")),
    key: z.string().min(1),
    label: z.string(),
    url: z.url({ protocol: /^https?$/ }),
  }),
);

function html(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export class CitationForms {
  private readonly forms: z.output<typeof catalog>;

  constructor(readonly file: string) {
    this.forms = existsSync(file) ? catalog.parse(JSON.parse(readFileSync(file, "utf8"))) : [];
  }

  resolve(authored: string): { key: string; link: string } {
    for (const form of this.forms) {
      const match = form.pattern.exec(authored);
      if (match === null) continue;
      const identifier = match[1];
      if (!identifier) throw new Error(`Citation form ${form.pattern} captures no identifier`);
      const href = html(form.url + encodeURIComponent(identifier));
      return { key: form.key, link: ` [<a href="${href}">${html(form.label + identifier)}</a>]` };
    }
    return { key: authored, link: "" };
  }
}
