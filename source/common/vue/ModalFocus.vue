<template>
  <FocusScope
    as-child
    trapped
    loop
    @mount-auto-focus="takeKeyboard"
  >
    <slot></slot>
  </FocusScope>
</template>

<script lang="ts">
/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        ModalFocus
 * CVM-Role:        View
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The keyboard of a modal dialog, by the dialog pattern of the
 *                  WAI-ARIA practices: it goes to the initial field or button
 *                  when the dialog opens, Tab stays in the dialog, and the
 *                  place that had the keyboard before the dialog gets it back
 *                  when the dialog closes, whatever closed it. The keys that
 *                  the author presses during both changes go to the place that
 *                  gets the keyboard. The slot holds the one element of the
 *                  dialog.
 *
 * END HEADER
 */
</script>

<script setup lang="ts">
import { reportError } from "@common/util/error-reporting";
import { holdKeys } from "@common/util/type-ahead";
import { FocusScope } from "reka-ui";
import { nextTick, onBeforeUnmount } from "vue";

const props = defineProps<{
  /** The field or button that gets the keyboard; the text of a field is selected */
  initialFocus: () => HTMLElement | null;
}>();

let opened: () => void = () => undefined;
holdKeys(
  () =>
    new Promise<void>((resolve) => {
      opened = resolve;
    }),
).catch((err) => reportError(err));

function takeKeyboard(event: Event): void {
  event.preventDefault();
  const target = props.initialFocus();
  target?.focus({ preventScroll: true });
  if (target instanceof HTMLInputElement) {
    target.select();
  }
  opened();
}

onBeforeUnmount(() => {
  opened();
  // FocusScope gives the keyboard back in a task after the dialog is gone.
  holdKeys(async () => {
    await nextTick();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }).catch((err) => reportError(err));
});
</script>
