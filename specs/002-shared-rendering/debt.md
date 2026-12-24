# Open minor findings

| Finding | Source | Owner |
| --- | --- | --- |
| The tasks that accept a milestone of the other repository (T058 to T065 here, T122, T126, T131, T136, T142, T150 and T156 in the card app) have no prerequisite in their own list, although the work that they accept needs the earlier milestone of the other list. The order of the units gives the correct sequence. | Artifact analysis 1, O4 | The next change of either task list |
| "Convert quotes to Magic Quotes" has no comparison case. With the default settings it changes no text, and the comparison set cannot name the setting of the quotes. | Independent review of T001 to T010, F2 | T058 |
| Files that T003, T004, T007 and T010 moved or changed have code comments, which the code rule does not permit, for example `packages/pandoc-editor/src/settings.ts` and `packages/pandoc-editor/src/references/snapshot-of-part.ts`. | Independent review of T001 to T010, F4 | The next change of each file |
