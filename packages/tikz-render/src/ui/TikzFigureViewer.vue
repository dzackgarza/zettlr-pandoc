<template>
  <div
    class="tikz-figure-viewer"
    :class="{ dark: props.theme === 'dark' }"
  >
    <img
      ref="imageElement"
      class="tikz-figure-viewer-source"
      :src="sourceUri"
      alt="TikZ figure"
    >
  </div>
</template>

<script setup lang="ts">
/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        TikZ figure viewer
 * CVM-Role:        View
 * License:         GNU GPL v3
 *
 * Description:     Thin Viewer.js adapter shared by every interactive TikZ
 *                  preview surface. Viewer.js owns pan/zoom, wheel, pointer,
 *                  touch/pinch, keyboard, toolbar and inline<->full mode.
 *                  This component decides only where a figure stands after
 *                  an edit or a new size of the panel: fitted to the panel,
 *                  or where the author put it.
 *
 * END HEADER
 */

import Viewer from "viewerjs";
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import "viewerjs/dist/viewer.css";
import { continuedPlace, type FigureFrame, type FigurePlace, figureFrame } from "../figure-frame";
import type { TikzPreviewTheme } from "../host";

const props = withDefaults(
  defineProps<{
    src: string;
    /** The rendered SVG behind `src`, which tells where its coordinates are. */
    markup: string;
    theme: TikzPreviewTheme;
    showFullscreenButton?: boolean;
  }>(),
  {
    showFullscreenButton: true,
  },
);

const imageElement = ref<HTMLImageElement | null>(null);
const sourceUri = ref(props.src);
let viewer: Viewer | null = null;
let sizeObserver: ResizeObserver | null = null;
let sourceRevision = 0;
/** The frame of the figure that Viewer.js shows now. */
let frame: FigureFrame = figureFrame(props.markup);
/**
 * Where the author put the figure by zoom or move. Until then it is null and
 * each figure is fitted to the panel. These are the two views of Gummi: one
 * that fits the page again after each compile, and a zoom that the author
 * chose, which keeps its scale and its place.
 */
let arrangement: FigurePlace | null = null;
/** True while this component places the figure, so that it is not taken for the author. */
let placing = false;
const VIEWER_TRANSITIONS: Viewer.TransitionOptions = {
  view: false,
  zoom: false,
  move: false,
};

async function waitForSourceImage(image: HTMLImageElement): Promise<void> {
  if (image.complete && image.naturalWidth > 0) {
    return;
  }

  await new Promise<void>((resolve) => {
    const finish = (): void => {
      image.removeEventListener("load", finish);
      image.removeEventListener("error", finish);
      resolve();
    };
    image.addEventListener("load", finish, { once: true });
    image.addEventListener("error", finish, { once: true });
  });
}

// Viewer.js intentionally refuses to enlarge an image past its natural raster
// dimensions when it computes the initial fit. That is appropriate for
// photographs but not for pdf2svg output: a 100px-wide SVG remains razor sharp
// when displayed at 400px, and the whole purpose of this dedicated viewer is to
// make the diagram comfortably inspectable. We therefore keep Viewer.js in
// charge of the transform and ask its public zoomTo() API for a contain fit that
// may exceed 1:1.
const FIT_COVERAGE = 0.88;

/** The image that Viewer.js shows, and the room above its toolbar. */
function shownFigure(): { image: HTMLImageElement; width: number; height: number } | null {
  const surface = imageElement.value?.parentElement?.querySelector(".tikz-workbench-viewerjs");
  const canvas = surface?.querySelector(".viewer-canvas");
  const image = canvas?.querySelector("img");
  if (!(canvas instanceof HTMLElement) || !(image instanceof HTMLImageElement)) {
    return null;
  }
  const canvasRect = canvas.getBoundingClientRect();
  const footer = surface?.querySelector(".viewer-footer");
  const footerHeight = footer instanceof HTMLElement ? footer.getBoundingClientRect().height : 0;
  const width = canvasRect.width;
  const height = canvasRect.height - footerHeight;
  // A hidden panel has no room, and a figure that is not loaded has no size.
  return width > 0 && height > 0 && image.naturalWidth > 0 && image.naturalHeight > 0
    ? { image, width, height }
    : null;
}

/** Puts the figure where the author arranged it, or else fits it to the panel. */
function placeFigure(): void {
  const shown = shownFigure();
  if (viewer === null || shown === null) {
    return;
  }
  const { naturalWidth, naturalHeight } = shown.image;
  placing = true;
  if (arrangement === null) {
    const ratio = Math.min(shown.width / naturalWidth, shown.height / naturalHeight) * FIT_COVERAGE;
    viewer.zoomTo(ratio, false);
    viewer.moveTo(
      (shown.width - naturalWidth * ratio) / 2,
      (shown.height - naturalHeight * ratio) / 2,
    );
  } else {
    viewer.zoomTo((arrangement.scale * frame.width) / naturalWidth, false);
    viewer.moveTo(arrangement.left, arrangement.top);
  }
  placing = false;
}

/** Keeps the place that a zoom or a move of the author gave the figure. */
function keepArrangement(): void {
  const shown = shownFigure();
  if (placing || shown === null) {
    return;
  }
  const { style } = shown.image;
  arrangement = {
    scale: Number.parseFloat(style.width) / frame.width,
    left: Number.parseFloat(style.marginLeft),
    top: Number.parseFloat(style.marginTop),
  };
}

function fitToAvailableSpace(): void {
  arrangement = null;
  placeFigure();
}

defineExpose({ fit: fitToAvailableSpace });

const toolbar: Viewer.ToolbarOptions = {
  zoomIn: true,
  zoomOut: true,
  oneToOne: true,
  // "Reset" means return to the useful contain fit for vector diagrams. 1:1
  // remains available separately through Viewer.js' own oneToOne control.
  reset: {
    click: () => {
      fitToAvailableSpace();
    },
  },
  prev: false,
  play: false,
  next: false,
  rotateLeft: false,
  rotateRight: false,
  flipHorizontal: false,
  flipVertical: false,
};

onMounted(() => {
  const image = imageElement.value;
  if (image === null) {
    throw new Error("TikzFigureViewer mounted without its source image element");
  }

  viewer = new Viewer(image, {
    // There is deliberately only one viewer mode in the preview. Viewer.js' inline
    // instance owns its own full()/exit() transition, so a sidecar promoted to
    // lightbox is the same viewer node rather than a second modal viewer.
    inline: true,
    button: props.showFullscreenButton,
    navbar: false,
    navigation: false,
    title: false,
    toolbar,
    focus: false,
    keyboard: true,
    loading: true,
    movable: true,
    rotatable: false,
    rotateOnGesture: false,
    rotateOnTouch: false,
    scalable: false,
    slideOnTouch: false,
    slideOnWheel: false,
    toggleOnDblclick: true,
    tooltip: true,
    zoomable: true,
    zoomOnGesture: true,
    zoomOnTouch: true,
    zoomOnWheel: true,
    initialCoverage: 0.9,
    className: "tikz-workbench-viewerjs",
    // This is a live vector preview, so transitions between intermediate
    // geometries are visual noise. Viewer.js still owns every transform and
    // gesture, but applies view/zoom/move immediately.
    transition: VIEWER_TRANSITIONS,
    // Viewer.js gives a figure its natural size when it is loaded, and this runs
    // before that is painted.
    viewed: placeFigure,
    zoomed: keepArrangement,
    moved: keepArrangement,
  });

  const panel = image.parentElement;
  if (panel === null) {
    throw new Error("TikzFigureViewer mounted without its panel element");
  }
  sizeObserver = new ResizeObserver(placeFigure);
  sizeObserver.observe(panel);
  // Viewer.js gives the figure its natural size again when the window changes.
  // Its listener is older, so it has run when this one does.
  window.addEventListener("resize", placeFigure);
});

watch(
  () => props.src,
  async (newSource) => {
    const revision = ++sourceRevision;
    const image = imageElement.value;
    if (viewer === null || image === null) {
      sourceUri.value = newSource;
      return;
    }

    sourceUri.value = newSource;
    await nextTick();
    // Keep Viewer.js' existing canvas on screen while the replacement SVG is
    // loaded invisibly by its source element. Updating only after that load
    // avoids a blank frame. A newer render supersedes this one without disturbing the
    // still-visible viewer.
    await waitForSourceImage(image);
    if (revision !== sourceRevision || viewer === null) {
      return;
    }
    const next = figureFrame(props.markup);
    if (arrangement !== null) {
      arrangement = continuedPlace(frame, arrangement, next);
    }
    frame = next;
    viewer.update();
  },
);

onBeforeUnmount(() => {
  window.removeEventListener("resize", placeFigure);
  sizeObserver?.disconnect();
  viewer?.destroy();
  viewer = null;
});
</script>

<style scoped lang="less">
.tikz-figure-viewer {
  position: relative;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.tikz-figure-viewer-source {
  /* Viewer.js clones this source into its own canvas. Never present both. */
  display: none;
}

/* Viewer.js writes the size that the panel had when the viewer was made. */
.tikz-figure-viewer :deep(.tikz-workbench-viewerjs) {
  width: 100% !important;
  height: 100% !important;
}

.tikz-figure-viewer :deep(.tikz-workbench-viewerjs.viewer-backdrop) {
  background: #f8f9f5;
}

.tikz-figure-viewer.dark :deep(.tikz-workbench-viewerjs.viewer-backdrop) {
  background: #10151b;
}

.tikz-figure-viewer :deep(.viewer-toolbar > ul) {
  display: flex;
  gap: 6px;
}

.tikz-figure-viewer :deep(.viewer-toolbar > ul > li) {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  margin: 0;
}

.tikz-figure-viewer :deep(.viewer-toolbar > ul > li::before) {
  margin: 0;
}

/*
 * pdf2svg output is black-on-transparent. Keep the existing dark-mode
 * readability rule, but apply it to Viewer.js' one canonical image surface so
 * inline and full mode cannot diverge.
 */
.tikz-figure-viewer.dark :deep(.tikz-workbench-viewerjs .viewer-canvas > img) {
  filter: invert(0.85) hue-rotate(180deg);
}
</style>
