/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        A file dragged out of the window
 * CVM-Role:        Utility Function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     A drag of the browser carries no file to another program, so
 *                  the system takes a drag over when it leaves the window.
 *
 * END HEADER
 */

import { mainProcessEcho } from "@common/util/change-documents";

const ipcRenderer = window.ipc;

/** The file whose drag the system took over last */
let takenOver: string | undefined;

/**
 * What ends a drag. A row that left the list during its drag gives the document
 * no `dragend`, so a drop and the start of the next drag end it too.
 */
const ENDS = ["dragend", "drop", "dragstart"] as const;

let stopFollowing: () => void = () => {};

/**
 * Follows a drag that begins now, and lets the system take it over when it
 * leaves the window.
 *
 * The browser tells of the leave in the same way when the drag ends over a place
 * that takes no drop: first a `dragleave` to nowhere, then the `dragend`. During
 * a drag the main process runs a loop of its own, which the end of the drag
 * stops after the task at hand; the `dragend` is sent behind that loop. So a
 * first echo can still be answered inside the loop, and a second one, asked at
 * that answer, comes after the `dragend`. A drag that it finds still outside has
 * left the window.
 */
export function followDragOut(filePath: string): void {
  stopFollowing();
  takenOver = undefined;
  let moves = 0;

  const leave = (event: DragEvent): void => {
    if (event.relatedTarget !== null) {
      return;
    }
    const move = ++moves;
    void mainProcessEcho()
      .then(mainProcessEcho)
      .then(() => {
        if (move === moves) {
          takenOver = filePath;
          ipcRenderer.send("window-controls", { command: "drag-start", payload: { filePath } });
        }
      });
  };
  const stay = (): void => {
    moves++;
    ipcRenderer.send("window-controls", { command: "drag-stop" });
  };
  const enter = (event: DragEvent): void => {
    if (event.relatedTarget === null) {
      stay();
    }
  };
  const stop = (): void => {
    stay();
    document.removeEventListener("dragleave", leave, true);
    document.removeEventListener("dragenter", enter, true);
    for (const type of ENDS) {
      document.removeEventListener(type, stop, true);
    }
    stopFollowing = () => {};
  };

  stopFollowing = stop;
  document.addEventListener("dragleave", leave, true);
  document.addEventListener("dragenter", enter, true);
  for (const type of ENDS) {
    document.addEventListener(type, stop, true);
  }
}

/**
 * The path of the row that a drop brings. A file that left the window and came
 * back is the same file, but it comes as one of the system.
 */
export function draggedPath(data: DataTransfer): string | undefined {
  const row = data.getData("text/x-zettlr-file");
  if (row !== "") {
    return (JSON.parse(row) as { path: string }).path;
  }
  const file = data.files.length === 1 ? window.getPathForFile(data.files[0]) : undefined;
  return file !== undefined && file === takenOver ? file : undefined;
}
