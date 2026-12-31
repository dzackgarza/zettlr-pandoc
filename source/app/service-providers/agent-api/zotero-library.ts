/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        ZoteroLibrary
 * CVM-Role:        Model
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The Zotero operations of the agent API. A search reads
 *                  Zotero's local API. An import goes to the local-write-api
 *                  add-on (https://github.com/dzackgarza/zotero-local-write-api):
 *                  Zotero identifies the source itself, and the add-on returns
 *                  the Better BibTeX citation key. An import answers after the
 *                  key is in the main citation database, which is the Better
 *                  BibTeX auto-export of the library.
 *
 * END HEADER
 */

import fs from "node:fs/promises";
import type {
  AgentErrorCode,
  ZoteroAddedItem,
  ZoteroExtractionsResponse,
  ZoteroIdentifierImportRequest,
  ZoteroIdentifierImportResponse,
  ZoteroSearchItem,
  ZoteroSearchResponse,
  ZoteroSourceRemediation,
  ZoteroUrlImportRequest,
  ZoteroUrlImportResponse,
} from "@dts/common/agent-api";
import type WorkspaceServiceProvider from "@providers/workspace-service";

/**
 * How long an import waits for its key to reach the main citation database.
 * Better BibTeX exports the library some seconds after a change, and the
 * citation watcher reloads the file one second after the write ends.
 */
const CITABLE_DEADLINE_MS = 30000;

/** The statuses of a failed read of Zotero's local API. */
export type ZoteroReadFailureStatus = 502 | 503;

/**
 * The statuses of a failed request to the local-write-api add-on: the 400,
 * 404 and 409 of the add-on (its ApiError), 502 for each other failure of
 * Zotero, and 503 for Zotero without the add-on or without an answer.
 */
export type ZoteroWriteFailureStatus = 400 | 404 | 409 | 502 | 503;

/** The statuses of a failed URL import: 422 is a source that no method identifies. */
export type ZoteroUrlImportFailureStatus = ZoteroWriteFailureStatus | 422;

export type ZoteroResult<Body, FailureStatus extends number> =
  | { ok: true; body: Body }
  | {
      ok: false;
      status: FailureStatus;
      code: AgentErrorCode;
      message: string;
      remediation?: ZoteroSourceRemediation;
    };

type ZoteroFailure<Status extends number> = Extract<ZoteroResult<never, Status>, { ok: false }>;

/** The fields of an item that Zotero's local API returns and the search reads. */
interface ZoteroApiItem {
  data: {
    key: string;
    itemType: string;
    citationKey?: string;
    title?: string;
    creators: ZoteroSearchItem["creators"];
    date?: string;
    DOI?: string;
    url?: string;
    tags: Array<{ tag: string }>;
  };
}

/** The add-on's error body (ErrorResponse in its openapi.yaml). */
interface AddonError {
  stage: string;
  error: string;
  details: {
    remediation?: {
      message: string;
      alternative_sources: Array<{ name: string; example: string }>;
    };
  };
}

/** An error answer of the add-on, with its HTTP status. */
interface AddonRefusal {
  ok: false;
  status: number;
  error: AddonError;
}

/**
 * The failure of a refused add-on request. The add-on's 400, 404 and 409 are
 * of the request and keep their status; each other status is a failure inside
 * Zotero, a 502 of this API.
 */
function addonFailure(
  refusal: AddonRefusal | ZoteroFailure<503>,
): ZoteroFailure<ZoteroWriteFailureStatus> {
  if (!("error" in refusal)) {
    return refusal;
  }
  const { status, error } = refusal;
  return {
    ok: false,
    status: status === 400 || status === 404 || status === 409 ? status : 502,
    code: "ZOTERO_REQUEST_FAILED",
    message: `${error.stage}: HTTP ${status} ${error.error}`,
  };
}

/** The 422 of a source that no method of the add-on identifies, with its remediation. */
function sourceNotIdentified(error: AddonError): ZoteroFailure<422> {
  const remediation = error.details.remediation;
  if (remediation === undefined) {
    throw new Error(
      "The Zotero add-on answered identify_source without a remediation; it is older than 3.4.0",
    );
  }
  return {
    ok: false,
    status: 422,
    code: "ZOTERO_SOURCE_NOT_IDENTIFIED",
    message: error.error,
    remediation: {
      message: remediation.message,
      alternativeSources: remediation.alternative_sources,
    },
  };
}

/** The add-on operations this API sends to POST /write. */
type AddonWriteRequest =
  | { operation: "get_item_children"; item_key: string }
  | {
      operation: "import_by_identifier";
      identifier: string;
      collection_keys?: string[];
    }
  | {
      operation: "import_from_url";
      url: string;
      collection_keys?: string[];
      fallback_metadata?: {
        title: string;
        year: string;
        creators: Array<{ last_name: string; first_name?: string }>;
      };
    };

interface AddonIdentifierImport {
  item_keys: string[];
  citation_keys: string[];
}

interface AddonUrlImport {
  item_key: string;
  citation_key: string;
  existing: boolean;
  method: ZoteroUrlImportResponse["method"];
  details: {
    final_url: string;
    attachment_failures: ZoteroUrlImportResponse["attachmentFailures"];
  };
}

interface AddonChildrenEnvelope {
  success: boolean;
  details: {
    children: Array<{
      item_key: string;
      title: string;
      child_type: "attachment" | "note";
      content_type?: string;
      file?: { state: "on_disk"; path: string } | { state: "missing" | "linked_url" };
    }>;
  };
}

export default class ZoteroLibrary {
  /** `origin` is the address of Zotero's local HTTP server. */
  constructor(
    readonly service: Pick<WorkspaceServiceProvider, "invoke">,
    readonly origin: string,
  ) {}

  async extractions(
    itemKey: string,
  ): Promise<ZoteroResult<ZoteroExtractionsResponse, ZoteroWriteFailureStatus>> {
    const response = await this.write<AddonChildrenEnvelope>({
      operation: "get_item_children",
      item_key: itemKey,
    });
    if (!response.ok) return response;
    if (!response.body.success) {
      throw new Error("Zotero returned an unsuccessful child listing with HTTP 200");
    }
    const extractions: ZoteroExtractionsResponse["extractions"] = [];
    for (const child of response.body.details.children) {
      if (child.child_type !== "attachment" || child.content_type !== "text/markdown") continue;
      if (child.file?.state !== "on_disk") {
        return {
          ok: false,
          status: 502,
          code: "ZOTERO_REQUEST_FAILED",
          message: `Markdown extraction ${child.item_key} has no local file`,
        };
      }
      try {
        extractions.push({
          attachmentKey: child.item_key,
          title: child.title,
          content: await fs.readFile(child.file.path, "utf8"),
        });
      } catch (error) {
        return {
          ok: false,
          status: 502,
          code: "ZOTERO_REQUEST_FAILED",
          message: `Cannot read markdown extraction ${child.item_key}: ${String(error)}`,
        };
      }
    }
    return { ok: true, body: { itemKey, extractions } };
  }

  async search(
    query: string,
    limit: number,
  ): Promise<ZoteroResult<ZoteroSearchResponse, ZoteroReadFailureStatus>> {
    const url = new URL("/api/users/0/items/top", this.origin);
    url.search = new URLSearchParams({
      q: query,
      limit: String(limit),
      itemType: "-attachment",
      sort: "dateAdded",
      direction: "desc",
    }).toString();
    const response = await this.read<ZoteroApiItem[]>(url);
    if (!response.ok) {
      return response;
    }
    const items = response.body.filter((item) => item.data.itemType !== "note");
    const results: Array<Omit<ZoteroSearchItem, "citable">> = [];
    for (const { data } of items) {
      if (data.citationKey === undefined || data.citationKey.length === 0) {
        return {
          ok: false,
          status: 502,
          code: "ZOTERO_REQUEST_FAILED",
          message: `Zotero item ${data.key} has no citation key; Better BibTeX keys every regular item`,
        };
      }
      results.push({
        itemKey: data.key,
        itemType: data.itemType,
        citationKey: data.citationKey,
        title: data.title,
        creators: data.creators,
        date: data.date,
        DOI: data.DOI,
        url: data.url,
        tags: data.tags.map((tag) => tag.tag),
      });
    }
    const citable = new Set(
      await this.service.invoke("citeproc-provider", {
        command: "held-by-main-library",
        payload: results.map((item) => item.citationKey),
      }),
    );
    return {
      ok: true,
      body: { items: results.map((item) => ({ ...item, citable: citable.has(item.citationKey) })) },
    };
  }

  async importIdentifier(
    request: ZoteroIdentifierImportRequest,
  ): Promise<ZoteroResult<ZoteroIdentifierImportResponse, ZoteroWriteFailureStatus>> {
    const response = await this.write<AddonIdentifierImport>({
      operation: "import_by_identifier",
      identifier: request.identifier,
      collection_keys: request.collectionKeys,
    });
    if (!response.ok) {
      return response;
    }
    const body = response.body;
    const items = await Promise.all(
      body.item_keys.map((itemKey, index) => this.addedItem(itemKey, body.citation_keys[index])),
    );
    return { ok: true, body: { items } };
  }

  async importUrl(
    request: ZoteroUrlImportRequest,
  ): Promise<ZoteroResult<ZoteroUrlImportResponse, ZoteroUrlImportFailureStatus>> {
    const fallback = request.fallbackMetadata;
    const response = await this.addon<AddonUrlImport>({
      operation: "import_from_url",
      url: request.url,
      collection_keys: request.collectionKeys,
      ...(fallback === undefined
        ? {}
        : {
            fallback_metadata: {
              title: fallback.title,
              year: fallback.year,
              creators: fallback.creators.map((creator) => ({
                last_name: creator.lastName,
                ...(creator.firstName === undefined ? {} : { first_name: creator.firstName }),
              })),
            },
          }),
    });
    if (!response.ok) {
      return "error" in response && response.error.stage === "identify_source"
        ? sourceNotIdentified(response.error)
        : addonFailure(response);
    }
    const body = response.body;
    return {
      ok: true,
      body: {
        item: await this.addedItem(body.item_key, body.citation_key),
        existing: body.existing,
        method: body.method,
        finalUrl: body.details.final_url,
        attachmentFailures: body.details.attachment_failures,
      },
    };
  }

  private async addedItem(itemKey: string, citationKey: string): Promise<ZoteroAddedItem> {
    return {
      itemKey,
      citationKey,
      citable: await this.service.invoke("citeproc-provider", {
        command: "await-main-library-item",
        payload: { citekey: citationKey, timeoutMs: CITABLE_DEADLINE_MS },
      }),
    };
  }

  /** A read of Zotero's local API. Each failure of Zotero is a 502 of this API. */
  private async read<Body>(url: URL): Promise<ZoteroResult<Body, ZoteroReadFailureStatus>> {
    const exchange = await this.exchange(url, undefined);
    if (!("response" in exchange)) {
      return exchange;
    }
    if (exchange.response.ok) {
      return { ok: true, body: JSON.parse(exchange.text) as Body };
    }
    return {
      ok: false,
      status: 502,
      code: "ZOTERO_REQUEST_FAILED",
      message: `Zotero ${exchange.response.status}: ${exchange.text}`,
    };
  }

  /**
   * A request to the add-on whose failure is a failure of Zotero. The add-on
   * answers identify_source only for import_from_url and resolve_url (its
   * document), so that stage here is no state of this API.
   */
  private async write<Body>(
    body: AddonWriteRequest,
  ): Promise<ZoteroResult<Body, ZoteroWriteFailureStatus>> {
    const response = await this.addon<Body>(body);
    if (response.ok) {
      return response;
    }
    if ("error" in response && response.error.stage === "identify_source") {
      throw new Error(
        `The Zotero add-on answered identify_source for ${body.operation}: ${response.error.error}`,
      );
    }
    return addonFailure(response);
  }

  /**
   * A request to the add-on: its answer, its error, or the failure of a
   * Zotero without the add-on or without an answer.
   */
  private async addon<Body>(
    body: AddonWriteRequest,
  ): Promise<{ ok: true; body: Body } | AddonRefusal | ZoteroFailure<503>> {
    const exchange = await this.exchange(new URL("/write", this.origin), body);
    if (!("response" in exchange)) {
      return exchange;
    }
    const { response, text } = exchange;
    if (response.ok) {
      return { ok: true, body: JSON.parse(text) as Body };
    }
    // The add-on answers each request with JSON. A route that no endpoint
    // serves gets Zotero's own text/plain 404: the add-on is not installed.
    if (response.headers.get("content-type") !== "application/json") {
      return {
        ok: false,
        status: 503,
        code: "ZOTERO_UNAVAILABLE",
        message: `Zotero answers at ${this.origin} without the local-write-api add-on: HTTP ${response.status} ${text}`,
      };
    }
    return { ok: false, status: response.status, error: JSON.parse(text) as AddonError };
  }

  /** One request to Zotero, or the failure of a Zotero that does not answer. */
  private async exchange(
    url: URL,
    body: AddonWriteRequest | undefined,
  ): Promise<{ response: Response; text: string } | ZoteroFailure<503>> {
    let response: Response;
    try {
      response = await fetch(url, {
        method: body === undefined ? "GET" : "POST",
        headers: body === undefined ? {} : { "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (error) {
      // fetch rejects with a TypeError when no server answers at the origin.
      if (!(error instanceof TypeError)) {
        throw error;
      }
      return {
        ok: false,
        status: 503,
        code: "ZOTERO_UNAVAILABLE",
        message: `Zotero does not answer at ${this.origin}: ${String(error.cause ?? error.message)}`,
      };
    }
    return { response, text: await response.text() };
  }
}
