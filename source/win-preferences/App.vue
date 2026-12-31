<template>
  <WindowChrome
    v-bind:title="windowTitle"
    v-bind:titlebar="true"
    v-bind:menubar="false"
    v-bind:tabbar-label="'Preferences'"
    v-bind:disable-vibrancy="!hasVibrancy"
  >
    <ListDetailSplit>
      <template #list>
        <div id="preferences-container-list">
          <TextControl
            v-model="query"
            v-bind:placeholder="searchPlaceholder"
            v-bind:search-icon="true"
            v-bind:autofocus="true"
            v-bind:reset="true"
            style="padding: 10px 10px 0px 10px;"
          ></TextControl>
          <SelectableList
            v-bind:items="groups"
            v-bind:editable="false"
            v-bind:selected-item="selectedItem"
            v-on:select="selectGroup($event)"
          ></SelectableList>
        </div>
      </template>
      <template #detail>
        <KeyboardShortcutsEditor v-if="showKeyboardShortcutsEditor" ref="shortcutsEditor" />
        <FormBuilder
          v-else-if="schema.fieldsets.length > 0"
          ref="form"
          v-bind:model="model"
          v-bind:schema="schema"
          v-bind:refusals="refusals"
          v-on:update:model-value="handleInput"
        ></FormBuilder>
        <div v-else id="no-results-message">
          {{ noResultsMessage }}
        </div>
      </template>
    </ListDetailSplit>
  </WindowChrome>
</template>

<script setup lang="ts">
/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Preferences
 * CVM-Role:        View
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This is the entry app for the preferences window.
 *
 * END HEADER
 */

import { trans } from "@common/i18n-renderer";
import { workspaceService } from "@common/modules/workspace-service";
import { followCitationProblems } from "@common/util/citation-problems";
import { reportError } from "@common/util/error-reporting";
import { resolveLangCode } from "@common/util/map-lang-code";
import { followQuickTexProblem } from "@common/util/quicktex-problem";
import SelectableList from "@common/vue/form/elements/SelectableList.vue";
import TextControl from "@common/vue/form/elements/TextControl.vue";
import FormBuilder from "@common/vue/form/FormBuilder.vue";
import ListDetailSplit from "@common/vue/window/ListDetailSplit.vue";
import WindowChrome from "@common/vue/window/WindowChrome.vue";
import type { TraySupport } from "@dts/common/environment";
import { type PreferenceNavigationTarget, PreferencesGroups } from "@dts/common/preferences";
import type { QuickTexProblem } from "@dts/common/quicktex";
import type { CitationResourceProblem } from "@dzack/pandoc-editor/references/citation-database";
import type { ConfigJsonValue } from "@providers/config/config-validation";
import type { ConfigOptions } from "@providers/config/get-config-template";
import { locateOption } from "@providers/config/locate-option";
import { useConfigStore } from "source/pinia";
import { computed, nextTick, onBeforeMount, onMounted, ref, toRaw, watch } from "vue";
import KeyboardShortcutsEditor from "./KeyboardShortcutsEditor.vue";
import { getPreferenceFieldsets, getPreferenceGroups } from "./schema";
import { shortcutSearchOf } from "./schema/shortcuts";

const ipcRenderer = window.ipc;
const configStore = useConfigStore();

interface PreferencesCategoryFieldset {
  group?: PreferencesGroups;
  title: string;
  help?: string;
  fields: unknown[];
}

interface PreferencesListItem {
  displayText: string;
  infoString?: string;
  icon?: string;
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

const hasVibrancy = computed(
  () => configStore.config.window.vibrancy && process.platform === "darwin",
);

const currentGroup = ref(0);
const query = ref("");
// Will be populated afterwards, contains the user dict
const userDictionaryContents = ref<string[]>([]);
// Will be populated afterwards, contains all dictionaries
const availableDictionaries = ref<Array<{ selected: boolean; value: string; key: string }>>([]);
// Will be populated afterwards, contains the available languages
const appLangOptions = ref<Record<string, string>>({});

// This will return the full object
const config = computed(() => configStore.config);

const noResultsMessage = computed(() => trans('No results for "%s"', query.value));
const searchPlaceholder = trans("Search");

const schema = computed(() => {
  return {
    fieldsets: filteredFieldsets.value,
    getFieldsetCategory: (fieldset: PreferencesCategoryFieldset) => {
      if (query.value === "") {
        return undefined;
      }

      const group = groups.value.find((g) => g.id === fieldset.group);

      if (group !== undefined && group.icon !== undefined) {
        return { icon: group.icon, title: group.displayText };
      } else {
        return undefined;
      }
    },
  };
});

const selectedItem = computed(() => (query.value === "" ? currentGroup.value : -1));

const shortcutsEditor = ref<InstanceType<typeof KeyboardShortcutsEditor> | null>(null);
const showKeyboardShortcutsEditor = computed(
  () => query.value === "" && groups.value[currentGroup.value].id === PreferencesGroups.Shortcuts,
);

// The files of the citation settings that the citation provider could not load
const citationProblems = ref<CitationResourceProblem[]>([]);
const quickTexProblem = ref<QuickTexProblem | undefined>(undefined);
const tray = ref<TraySupport | undefined>(undefined);

// For each setting whose last value from its field the main process refused,
// the reason. The setting keeps its old value until the field gives one that
// its rule accepts.
const refusals = ref<Record<string, string>>({});
// The values that the author entered and that are not the saved ones: the main
// process has not answered yet, or it refused the value. A field shows its
// entered value.
const entered = ref<Record<string, ConfigJsonValue>>({});

const fieldsets = computed(() => {
  return getPreferenceFieldsets(
    configStore.config,
    appLangOptions.value,
    citationProblems.value,
    quickTexProblem.value,
    tray.value,
  );
});

const filteredFieldsets = computed(() => {
  const q = query.value.toLowerCase().trim();

  if (q === "") {
    // No active search, so simply return the currently active group
    const activeGroup = groups.value[currentGroup.value].id;
    return fieldsets.value.filter((f) => f.group === activeGroup);
  }

  return fieldsets.value.filter((f) => {
    // BUG: Somehow TypeScript (and ESLint!) knows that everything here works
    // out but STILL insists on explicitly casting everything to boolean. I
    // don't know why.

    // Match relevancy:
    // 1. Search term is in card title
    if (Boolean(f.title.toLowerCase().includes(q))) {
      return true;
    }

    if (Boolean(f.help?.toLowerCase().includes(q))) {
      return true;
    }

    for (const field of f.fields) {
      if ("label" in field && Boolean(field.label?.toLowerCase().includes(q))) {
        return true;
      } else if ("info" in field && Boolean(field.info?.toLowerCase().includes(q))) {
        return true;
      } else if (field.type === "radio" || field.type === "select") {
        for (const option in field.options) {
          if (option.toLowerCase().includes(q)) {
            return true;
          }
        }
      }
    }
    return false;
  });
});

const groups = computed<Array<PreferencesListItem & { id: PreferencesGroups }>>(() => {
  return getPreferenceGroups();
});

const windowTitle = computed(() => {
  if (query.value !== "") {
    return trans("Searching: %s", query.value);
  } else if (process.platform === "darwin") {
    return groups.value[currentGroup.value].displayText;
  } else {
    return trans("Preferences");
  }
});

const model = computed(() => {
  // The model to be passed on will simply be a merger of custom values
  // and the configuration object. This way we can safely change some of
  // these values without risking to overwrite the model (which we have
  // done in a previous iteration of the preferences ...)
  const shown: ConfigOptions = JSON.parse(JSON.stringify(config.value));
  for (const [option, value] of Object.entries(entered.value)) {
    const { holder, key } = locateOption(shown, option);
    holder[key] = value;
  }
  return {
    userDictionaryContents: userDictionaryContents.value,
    availableDictionaries: availableDictionaries.value,
    ...shown,
  };
});

/**
 * Switches out the preferences tab based on the value of currentTab.
 */
watch(currentGroup, () => {
  setTitle();
  location.hash = "#" + currentGroup.value;
});

/**
 * Initialise values during component mount
 */
onMounted(() => {
  setTitle();
  populateDynamicValues();
  const startupTarget = preferenceTargetFromLocation();
  if (startupTarget !== undefined) {
    revealPreferenceTarget(startupTarget).catch((err) =>
      reportError("[Preferences] Could not reveal startup target", err),
    );
  } else if (location.hash !== "") {
    const groupId = parseInt(location.hash.substring(1), 10);
    if (Object.values(PreferencesGroups).includes(groupId)) {
      currentGroup.value = groupId;
    }
  }
});

/** Initial cross-window deep-link encoded by the main-process window owner. */
function preferenceTargetFromLocation(): PreferenceNavigationTarget | undefined {
  const params = new URLSearchParams(location.search);
  const rawGroup = params.get("group");
  if (rawGroup === null) {
    return undefined;
  }
  const group = Number.parseInt(rawGroup, 10);
  if (!Object.values(PreferencesGroups).includes(group)) {
    reportError(new Error(`Preferences URL names unknown group ${rawGroup}`));
    return undefined;
  }
  return {
    group: group as PreferencesGroups,
    fieldsetTitle: params.get("fieldset") ?? undefined,
    model: params.get("model") ?? undefined,
  };
}

/**
 * Listen to events in order to adapt display.
 */
onBeforeMount(() => {
  followCitationProblems((problems) => {
    citationProblems.value = problems;
  });
  followQuickTexProblem((problem) => {
    quickTexProblem.value = problem;
  });
  workspaceService.onChange(["dictionary-provider"], populateDynamicValues);
  ipcRenderer.on("preferences-navigate", (_event, target) => {
    revealPreferenceTarget(target).catch((err) =>
      reportError("[Preferences] Could not reveal preference target", err),
    );
  });
});

/** Opens one launcher-selected Preferences group/control in this window. */
async function revealPreferenceTarget(target: PreferenceNavigationTarget): Promise<void> {
  const groupIndex = groups.value.findIndex((group) => group.id === target.group);
  if (groupIndex < 0) {
    throw new Error(`Unknown Preferences group ${target.group}`);
  }

  // A launcher deep-link is navigation, not a Preferences text search. Clear a
  // previous search so the target's group is actually mounted.
  query.value = "";
  currentGroup.value = groupIndex;
  await nextTick();

  if (shortcutsEditor.value !== null) {
    await shortcutsEditor.value.search(shortcutSearchOf(target));
    return;
  }

  let destination: HTMLElement | undefined;
  if (target.model !== undefined) {
    destination = Array.from(document.querySelectorAll<HTMLElement>("[name]")).find(
      (element) => element.getAttribute("name") === target.model,
    );
  }
  if (destination === undefined && target.fieldsetTitle !== undefined) {
    destination = Array.from(
      document.querySelectorAll<HTMLElement>("[data-form-fieldset-title]"),
    ).find((element) => element.dataset.formFieldsetTitle === target.fieldsetTitle);
  }
  if (destination === undefined) {
    return;
  }

  destination.scrollIntoView({ block: "center" });
  const focusTarget = destination.matches("input, select, textarea, button")
    ? destination
    : destination.querySelector<HTMLElement>("input, select, textarea, button");
  focusTarget?.focus();
}

/**
 * Called whenever a form value changes, and updates that specific setting.
 *
 * @param   {string}  prop  The property that has changed
 * @param   {any}     val   The value of that property.
 */
function handleInput(prop: string, val: unknown): void {
  // We do have an easy time here
  if (prop === "userDictionaryContents") {
    // The user dictionary is not handled by the config
    if (!isStringArray(val)) {
      reportError(new TypeError("The user dictionary form value was not a string array."));
      return;
    }
    workspaceService
      .invoke("dictionary-provider", {
        command: "set-user-dictionary",
        payload: val,
      })
      .catch((err) => reportError(err));
  } else if (prop === "availableDictionaries") {
    // We have to extract the selected dictionaries and send their keys only
    const enabled = (val as Array<{ selected: boolean; value: string; key: string }>)
      .filter((elem) => elem.selected)
      .map((elem) => elem.key);
    configStore.setConfigValue("selectedDicts", enabled);
    // Additionally, we have to backpropagate the new stuff down the pipe
    // so that the list view has them again
  } else {
    // By default, we should have the correct value already, we just need to
    // treat (complex) lists as special (not even token inputs).

    // NOTE: Due to Vue 3 we MUST deproxy anything here. Since config values
    // are always either dictionaries, lists, or primitives, we can safely
    // do it the brute-force-way and stringify it. This will basically read
    // out every value from the proxy and store it in vanilla objects/arrays
    // again.
    const value: ConfigJsonValue = JSON.parse(JSON.stringify(val));
    entered.value[prop] = value;
    configStore.submitFormValue(prop, value).then(
      (refusal) => {
        if (toRaw(entered.value[prop]) !== value) {
          return; // The author entered a later value, which has its own answer.
        }
        if (refusal === null) {
          delete entered.value[prop];
          delete refusals.value[prop];
        } else {
          refusals.value[prop] = refusal;
        }
      },
      (failure: Error) => reportError(`Could not set ${prop}`, failure),
    );
  }
}

/**
 * Sets the window title corresponding to the current tab.
 */
function setTitle(): void {
  if (process.platform === "darwin") {
    // Apple's Human Interface Guidelines state the window title should be
    // the current tab.
    document.title = groups.value[currentGroup.value].displayText;
  }
}

/**
 * Populates dynamic fields (that is, those configurations that are not
 * controlled by the configuration provider).
 */
function populateDynamicValues(): void {
  // Get a list of all available languages
  ipcRenderer
    .invoke("application", {
      command: "get-available-languages",
    })
    .then((languages) => {
      const options: Record<string, string> = {};
      languages.map((lang: string) => {
        options[lang] = resolveLangCode(lang, "name");
        return null;
      });
      appLangOptions.value = options;
    })
    .catch((err) => reportError(err));

  ipcRenderer
    .invoke("environment-info")
    .then((environment) => {
      tray.value = environment.tray;
    })
    .catch((err) => reportError(err));

  // Also, get a list of all available dictionaries
  ipcRenderer
    .invoke("application", {
      command: "get-available-dictionaries",
    })
    .then((dictionaries) => {
      const values: Array<{ selected: boolean; value: string; key: string }> = [];
      dictionaries.map((dict: string) => {
        values.push({
          selected: model.value.selectedDicts.includes(dict),
          value: resolveLangCode(dict, "name"),
          key: dict,
        });
        return null;
      });

      availableDictionaries.value = values;
    })
    .catch((err) => reportError(err));

  // Retrieve the user dictionary
  workspaceService
    .invoke("dictionary-provider", {
      command: "get-user-dictionary",
    })
    .then((dictionary) => {
      if (!isStringArray(dictionary)) {
        throw new TypeError("The dictionary provider returned a non-string array.");
      }
      userDictionaryContents.value = dictionary;
    })
    .catch((err) => reportError(err));
}

function selectGroup(which: number): void {
  if (query.value === "") {
    currentGroup.value = which;
  }
}
</script>

<style lang="less">
#preferences-container-list {
  display: flex;
  flex-direction: column;
  max-height: stretch;
  margin-bottom: 20px;
}

#no-results-message {
  font-size: 200%;
  text-align: center;
  font-weight: bold;
  margin-top: 20vh;
}
</style>
