<template>
  <div class="tikz-compiler-preview" :class="{ dark: props.theme === 'dark' }">
    <div
      v-if="state.failure === null || state.lastGood !== null"
      class="tikz-compiler-preview-canvas tikz-live-preview-canvas"
      :class="{ stale: state.stale || state.failure !== null }"
    >
      <TikzFigureViewer
        v-if="state.lastGood !== null"
        ref="figureViewer"
        class="tikz-compiler-preview-figure tikz-live-preview-figure"
        :src="props.host.figureUrl(state.lastGood.result)"
        :markup="state.lastGood.result.html"
        :data-svg-path="state.lastGood.result.svgPath"
        :theme="props.theme"
        :show-fullscreen-button="false"
      />
      <div
        v-else-if="state.pending"
        class="tikz-compiler-preview-placeholder tikz-live-preview-placeholder"
      >
        Rendering TikZ…
      </div>
      <div
        v-else
        class="tikz-compiler-preview-placeholder tikz-live-preview-placeholder"
      >
        No successful render yet.
      </div>
    </div>

    <div
      v-if="state.failure !== null"
      class="tikz-compiler-preview-error tikz-live-preview-error"
      role="status"
    >
      <div class="tikz-compiler-preview-error-header">
        <strong>{{ failureSummary }}</strong>
        <button type="button" @click="copyDiagnostics">Copy diagnostics</button>
      </div>
      <pre v-if="failureDetails !== ''">{{ failureDetails }}</pre>
    </div>
  </div>
</template>

<script setup lang="ts">
/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Compiler-backed TikZ preview
 * CVM-Role:        View
 * License:         GNU GPL v3
 *
 * Description:     Shows one state of the live preview: the last good
 *                  figure, and the failure of the present source.
 *
 * END HEADER
 */

import { computed, nextTick, ref, watch } from "vue";
import { tikzCompilerLogHeadline } from "../compiler-log";
import type { TikzPreviewHost, TikzPreviewTheme } from "../host";
import type { TikzLivePreviewState, TikzRenderFailure } from "../live-preview";
import TikzFigureViewer from "./TikzFigureViewer.vue";

const props = defineProps<{
  state: TikzLivePreviewState;
  host: TikzPreviewHost;
  theme: TikzPreviewTheme;
  fullscreen: boolean;
}>();

interface FigureViewerHandle {
  fit: () => void;
}

const figureViewer = ref<FigureViewerHandle | null>(null);

watch(
  () => props.fullscreen,
  async () => {
    await nextTick();
    figureViewer.value?.fit();
  },
);

function summarizeFailure(failure: TikzRenderFailure): string {
  switch (failure.kind) {
    case "compile-error": {
      const first = failure.errors[0];
      if (first !== undefined) return `TikZ line ${first.line}: ${first.message}`;
      const headline = tikzCompilerLogHeadline(failure.log);
      return headline === null ? "TikZ failed to compile without compiler output." : headline;
    }
    case "missing-tools":
      return `TikZ tools not found: ${failure.missing.join(", ")}`;
    case "toolchain-probe-failed":
      return `TikZ cannot use ${failure.tool}: ${failure.cause}`;
    case "pandoc-error": {
      const headline = tikzCompilerLogHeadline(failure.log);
      return headline === null ? "Pandoc returned no diagnostic." : headline;
    }
    case "render-terminated":
      return `TikZ render was terminated by ${failure.signal}.`;
    case "render-timeout":
      return `TikZ render did not finish in ${String(failure.timeoutMs / 1000)} s and was stopped.`;
    default: {
      const unhandled: never = failure;
      return String(unhandled);
    }
  }
}

const failureSummary = computed(() =>
  props.state.failure === null ? "" : summarizeFailure(props.state.failure),
);

const failureDetails = computed(() => {
  const failure = props.state.failure;
  if (failure === null) {
    return "";
  }
  if (failure.kind === "compile-error") {
    return (
      failure.log ||
      failure.errors
        .map((error) => `line ${error.line}: ${error.message}\n${error.sourceLine}`)
        .join("\n\n")
    );
  }
  if (
    failure.kind === "pandoc-error" ||
    failure.kind === "render-terminated" ||
    failure.kind === "render-timeout"
  ) {
    return failure.log;
  }
  return "";
});

function copyDiagnostics(): void {
  void navigator.clipboard
    .writeText(failureDetails.value || failureSummary.value)
    .catch((error) => {
      props.host.reportError("Could not copy TikZ diagnostics", error);
    });
}
</script>

<style scoped lang="less">
.tikz-compiler-preview {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.tikz-compiler-preview-canvas {
  flex: 1 1 auto;
  min-height: 0;
  overflow: hidden;
}

.tikz-compiler-preview-canvas.stale .tikz-compiler-preview-figure { opacity: 0.78; }

// With a last good figure above it, the complete log takes at most half the height.
.tikz-compiler-preview-canvas + .tikz-compiler-preview-error {
  flex: 0 1 auto;
  max-height: 50%;
}

.tikz-compiler-preview-figure {
  width: 100%;
  height: 100%;
  min-height: 0;
  transition: opacity 100ms ease;
}

.tikz-compiler-preview-placeholder {
  height: 100%;
  display: grid;
  place-items: center;
  opacity: 0.55;
  font-style: italic;
  text-align: center;
}

.tikz-compiler-preview-error {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  border-top: 1px solid rgba(192, 57, 43, 0.38);
  padding: 7px 10px;
  color: #a93226;
  background: rgba(192, 57, 43, 0.055);
  font-size: 0.78rem;
  cursor: text;
  user-select: text;
  -webkit-user-select: text;

  * {
    user-select: text;
    -webkit-user-select: text;
  }

  .tikz-compiler-preview-error-header {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 1rem;
  }
  button { cursor: pointer; }
  pre {
    margin: 8px 0 0;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    font-size: 0.75rem;
  }
}

.tikz-compiler-preview.dark .tikz-compiler-preview-error {
  color: #e67e73;
  background: rgba(192, 57, 43, 0.08);
}
</style>
