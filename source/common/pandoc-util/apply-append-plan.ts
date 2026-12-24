import type { ProjectSettings } from "@dts/common/fsal";
import type { AppendAndContinuePlan } from "@dzack/pandoc-editor/references/types";

/**
 * Applies an append-and-continue plan to a ProjectSettings value, returning
 * the new settings object the 'update-project-properties' command consumes.
 *
 * @param   {ProjectSettings}        settings  The current project settings
 * @param   {AppendAndContinuePlan}  plan      The plan to apply
 *
 * @return  {ProjectSettings}                  The new settings (input unmutated)
 */
export function applyAppendPlan(
  settings: ProjectSettings,
  plan: AppendAndContinuePlan,
): ProjectSettings {
  return {
    ...settings,
    files: [...settings.files, ...plan.appendFiles],
  };
}
