import type {
  ExternalLinterRunRequest,
  ExternalLinterRunResponse,
} from "@common/diagnostics/external-linter";
import type { AppServiceContainer } from "source/app/app-service-container";
import {
  externalLinterPluginPath,
  flowmarkToolPython,
  runFlowmarkProcess,
} from "./flowmark-runtime";

export interface ExternalLinterBackend {
  id: string;
  run: (
    app: AppServiceContainer,
    request: ExternalLinterRunRequest,
  ) => Promise<ExternalLinterRunResponse>;
}

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

function externalLinterResponse(raw: string): ExternalLinterRunResponse {
  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== "object" || parsed === null) {
    throw new Error("External linter returned a non-object payload.");
  }
  const candidate = parsed as Partial<ExternalLinterRunResponse>;
  if (!Array.isArray(candidate.diagnostics)) {
    throw new Error("External linter returned no diagnostics array.");
  }
  return {
    diagnostics: candidate.diagnostics,
    ...(candidate.metadata === undefined ? {} : { metadata: candidate.metadata }),
  };
}

async function runLanguageToolBackend(
  app: AppServiceContainer,
  request: ExternalLinterRunRequest,
): Promise<ExternalLinterRunResponse> {
  const config = app.config.getConfig().editor.lint.languageTool;
  const disabledRules = [
    ...new Set([
      ...config.ignoredRules.map((rule) => rule.id),
      ...strings(request.context?.disabledRules),
    ]),
  ];
  const context: Record<string, unknown> = {
    ...request.context,
    active: config.active,
    level: config.level,
    motherTongue: config.motherTongue,
    variants: config.variants,
    backend: config.provider,
    customServer: config.customServer,
    username: config.username,
    apiKey: config.apiKey,
    disabledRules,
  };
  const outcome = await runFlowmarkProcess({
    command: await flowmarkToolPython(),
    argv: [externalLinterPluginPath("language_tool.py")],
    input: JSON.stringify({ text: request.text, context }),
    env: process.env,
    timeoutMs: 60_000,
  });
  if (!outcome.ok) {
    return {
      diagnostics: [],
      metadata: { lastError: outcome.message },
    };
  }
  try {
    return externalLinterResponse(outcome.stdout);
  } catch (error) {
    return {
      diagnostics: [],
      metadata: {
        lastError: error instanceof Error ? error.message : String(error),
      },
    };
  }
}

const BACKENDS = new Map<string, ExternalLinterBackend>();

export function registerExternalLinterBackend(backend: ExternalLinterBackend): void {
  if (BACKENDS.has(backend.id)) {
    throw new Error("External linter already registered: " + backend.id);
  }
  BACKENDS.set(backend.id, backend);
}

registerExternalLinterBackend({
  id: "language-tool",
  run: runLanguageToolBackend,
});

export function registeredExternalLinters(): string[] {
  return [...BACKENDS.keys()].sort();
}

export async function runExternalLinter(
  app: AppServiceContainer,
  request: ExternalLinterRunRequest,
): Promise<ExternalLinterRunResponse> {
  const backend = BACKENDS.get(request.id);
  if (backend === undefined) {
    throw new Error("Unknown external linter: " + request.id);
  }
  return await backend.run(app, request);
}
