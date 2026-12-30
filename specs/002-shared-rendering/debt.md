# Shared rendering findings

Each receipt in the [two task lists](plan.md#inputs-from-the-other-application) names the required producer tasks and checks their exact revision (artifact analysis 1, O4).

| Finding | Source | Owner |
| --- | --- | --- |
| "Convert quotes to Magic Quotes" has no comparison case. With the default settings it changes no text, and the comparison set cannot name the setting of the quotes. | Independent review of T001 to T010, F2 | T053 |
| Files that T003, T004, T007 and T010 moved or changed have code comments, which the code rule does not permit, for example `packages/pandoc-editor/src/settings.ts` and `packages/pandoc-editor/src/references/snapshot-of-part.ts`. | Independent review of T001 to T010, F4 | The next change of each file |
