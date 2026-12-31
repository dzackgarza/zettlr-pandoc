import type { CitationReading } from "@common/language-server/document-references";
import { requireSuccess, runProcess } from "@dzack/external-process/run-process";
import { type CiteItem, parseCitationSuffix } from "@dzack/pandoc-editor/parser/citation-parser";
import { LRUCache } from "lru-cache";
import { z } from "zod";
import { PROCESS_PRIORITY, type ProcessQueue, type ProcessTurn } from "../process-queue";

const json = z.json();
type PandocJSON = z.infer<typeof json>;
const citationItems = z.array(
  z.object({
    citationId: z.string(),
    citationPrefix: z.array(json),
    citationSuffix: z.array(json),
    citationMode: z.object({ t: z.enum(["NormalCitation", "SuppressAuthor", "AuthorInText"]) }),
  }),
);
const documentSchema = z.object({
  blocks: z.array(
    z.object({
      t: z.literal("Div"),
      c: z.tuple([
        z.tuple([z.string(), z.array(z.string()), z.array(z.tuple([z.string(), z.string()]))]),
        z.array(json),
      ]),
    }),
  ),
});

/** What Pandoc reads in the source of one citation. */
interface PandocReading {
  /** Absent when Pandoc does not consume the whole source as one citation. */
  citation?: Omit<CitationReading, "source">;
}

function inlineText(value: PandocJSON): string {
  if (Array.isArray(value)) return value.map(inlineText).join("");
  if (value === null || typeof value !== "object") return "";
  if (value.t === "Str" && typeof value.c === "string") return value.c;
  if (value.t === "Space" || value.t === "SoftBreak" || value.t === "LineBreak") return " ";
  if (value.t === "Code" && Array.isArray(value.c) && typeof value.c[1] === "string")
    return value.c[1];
  return value.c === undefined ? "" : inlineText(value.c);
}

const citationParagraph = z
  .array(
    z.object({
      t: z.literal("Para"),
      c: z
        .array(z.object({ t: z.literal("Cite"), c: z.tuple([citationItems, z.array(json)]) }))
        .length(1),
    }),
  )
  .length(1);

/**
 * Pandoc owns citation IDs, modes and affixes; the editor owns source ranges.
 * Pandoc reads each citation alone in its own Div, so its reading depends only
 * on the source of the citation. A document that was read before needs Pandoc
 * again only for the citations that an edit changed.
 * https://pandoc.org/MANUAL.html#citations
 * https://hackage.haskell.org/package/pandoc-types/docs/Text-Pandoc-Definition.html
 */
export class CitationReadings {
  private readonly readings = new LRUCache<string, PandocReading>({ max: 20000 });

  constructor(private readonly processes: ProcessQueue) {}

  /**
   * The citations among these sources that Pandoc read before, and the sources
   * that it did not read. A source in neither is no citation to Pandoc.
   */
  known(sources: Iterable<string>): { citations: CitationReading[]; unread: string[] } {
    const citations: CitationReading[] = [];
    const unread: string[] = [];
    for (const source of sources) {
      const reading = this.readings.get(source);
      if (reading === undefined) {
        unread.push(source);
      } else if (reading.citation !== undefined) {
        citations.push({ source, ...reading.citation });
      }
    }
    return { citations, unread };
  }

  /** Reads the sources with one Pandoc process and keeps the readings. */
  async read(sources: readonly string[], signal: AbortSignal): Promise<void> {
    const { result } = this.processes.enqueue(async (turn) => await readWithPandoc(sources, turn), {
      priority: PROCESS_PRIORITY.edited,
      signal,
    });
    for (const [source, reading] of await result) {
      this.readings.set(source, reading);
    }
    if (this.known(sources).unread.length > 0) {
      throw new Error(
        `The document has more distinct citations than the ${this.readings.max} that the reading cache holds`,
      );
    }
  }
}

/** Indexed Divs give each source its reading without a search in the normalized text. */
async function readWithPandoc(
  sources: readonly string[],
  { signal, osPriority }: ProcessTurn,
): Promise<Map<string, PandocReading>> {
  const readings = new Map<string, PandocReading>();
  const sourceOfDiv = new Map(sources.map((source, index) => [`citation-${index}`, source]));
  const fence = ":".repeat(
    Math.max(
      3,
      ...sources.flatMap((source) =>
        Array.from(source.matchAll(/^:{3,}/gm), (match) => match[0].length + 1),
      ),
    ),
  );
  const input = sources
    .map((source, index) => `${fence} {#citation-${index}}\n${source}\n${fence}`)
    .join("\n\n");
  const output = requireSuccess(
    "pandoc",
    await runProcess({
      command: "pandoc",
      args: ["--from=markdown", "--to=json"],
      env: process.env,
      input,
      timeLimitMs: "none",
      waitForGroup: false,
      signal,
      osPriority,
    }),
  );
  const document = documentSchema.parse(JSON.parse(output));
  if (document.blocks.length !== sources.length) {
    throw new Error(
      `Pandoc returned ${document.blocks.length} blocks for ${sources.length} citation sources`,
    );
  }
  for (const block of document.blocks) {
    const source = sourceOfDiv.get(block.c[0][0]);
    if (source === undefined)
      throw new Error("Pandoc returned an unrecognized citation source range");
    const paragraph = citationParagraph.safeParse(block.c[1]);
    // A candidate is replaceable only when Pandoc consumes its entire range.
    if (!paragraph.success) {
      readings.set(source, {});
      continue;
    }
    const cluster = paragraph.data[0].c[0].c[0];
    const items = cluster.map((item) => {
      // CSL's locator is an interpretation of the Pandoc suffix. Reuse the
      // shared CSL locator adapter after Pandoc normalizes affixes.
      const result: CiteItem = {
        id: item.citationId,
        ...parseCitationSuffix(inlineText(item.citationSuffix)),
      };
      const prefix = inlineText(item.citationPrefix);
      if (prefix !== "") result.prefix = prefix;
      if (item.citationMode.t === "SuppressAuthor") result["suppress-author"] = true;
      return result;
    });
    readings.set(source, {
      citation: { items, composite: cluster[0].citationMode.t === "AuthorInText" },
    });
  }
  return readings;
}
