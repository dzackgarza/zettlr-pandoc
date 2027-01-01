# 34. Drag and drop

- **The document accepts every drag.** `win-main/index.ts` prevents the default
  of `dragenter` and of `dragover` on the document. The browser gives a `drop`
  only when the last event before the release was prevented, and that event is a
  `dragenter` whenever the pointer came upon a new element. A component that
  stops one of these events from reaching the document prevents its default
  itself (`EditorPane.vue`). Events between two elements of one shadow root stay
  inside it, so the parts of an icon are no targets (`load-icons.ts`).
- **A row is its elements too.** `dragenter` and `dragleave` come for each
  element inside a row. The state of a row (its highlight, the wait before a
  folder opens) changes only when `relatedTarget` is outside the row, and a drop
  acts on `currentTarget`.
- **The system takes over a drag that left the window.** A drag of the browser
  carries no file to another program, so `file-manager/util/drag-out.ts` asks the
  main process for `webContents.startDrag`. On Linux with X11, Chromium ignores
  that call while the drag of the browser goes on, so there another program gets
  no file, as in Zettlr. A drag that ends over a place that
  takes no drop, or by Escape, gives the same `dragleave` as one that leaves the
  window; its `dragend` comes before the answer to the second of two echoes from
  the main process, and then no second drag begins. The position of the events
  tells nothing here: it is zero in both cases.
- **A dragged section lands between whole sections.** It moves with everything
  below its heading, as a subtree of Org mode does, and no other section gets
  another parent (`sectionLanding`, `commands/move-section.ts`). The line in the
  outline stands where the section lands, not below the row under the pointer.
  `ToCTab.vue` works out the place for the whole list, so the space below the
  last row is the end of the document, and the `dragend` of each drag removes
  the line.
- **Proof:** `e2e/file-manager-modes.spec.ts`, and for sections
  `test/move-section.spec.ts` and `e2e/keyboard-returns-to-text.spec.ts`.
