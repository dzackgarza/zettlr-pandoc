# 35. Steps of the undo history

- **Each command that changes the text is one step of the undo history.** The
  author takes back the last thing that the author did, whoever wrote the
  text for it: Vim undoes `:e!`, LibreOffice Writer undoes Accept All, and VS
  Code undoes Replace All in every file. A new command of that kind does not
  invent an undo of its own.
- **A command in the editor dispatches its change there**, and the history of
  CodeMirror has it. No transaction of the author carries
  `addToHistory: false`. This covers the keys, the menus of tables, links and
  formulas, the format, and the panels that write into the text at the caret.
- **The main process makes a shared step** when it changes the text itself
  (`SharedStep`, `types/common/documents.ts`). Each open document gets an
  update with the id of the step, and the patched `@codemirror/commands`
  (`sharedEdit`) puts it into the history of each editor, between the steps
  of the author and in the order in which they were made. An undo or a redo of
  it in one editor sends an update that carries the same id, and the other
  editors take the step out of their history wherever it stands. The kinds:
  - `file`: "Load from disk", and the text of a file that another program
    wrote (`loadFileTextLocked`). The step also holds which text of the file
    the document knows (`Document.fileSteps`): after the undo the document is
    changed on disk again, and a save asks.
  - `review`: Accept, Reject, Accept all, Reject all and the end of a review
    (`commitReviewMutation`). `documents/shared-step-state.ts` holds the
    states of the proposed changes and the anchors of the annotations before
    and after the step, and moves them over what the author wrote since.
  - `workspace-edit`: an edit of several documents
    ([Edits of several documents](multi-document-edits.md)).
- **A change that the author did not ask for is no step**: a proposal of an
  agent, and the letters that another pane types. The histories map over it.
  The text of another program is the exception, as in Vim and VS Code,
  because the author otherwise cannot get back the text that it replaced.
- **The records of the main process end with the histories.**
  `recordUndoStep` (`common/util/undo-steps.ts`) drops a record that so many
  newer steps follow that no editor can reach it. `UNDO_STEPS` is the length
  of both.
- *Why:* each of these changes arrived in the editor as a change from
  outside, which the history of CodeMirror does not hold. The undo took back
  what the author had typed before it, and the text that it had replaced was
  gone (#339, #345, #346).
- **Proof:** `test/shared-undo-step.spec.ts`,
  `test/undo-load-and-review.spec.ts`,
  `test/reference-rename-authority.spec.ts`, `e2e/search-replace.spec.ts`.
