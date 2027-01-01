/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        showToast function and the notification log
 * CVM-Role:        Utility Function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     In-window notifications for renderer processes, with
 *                  the usual toast and notification-center semantics
 *                  (VS Code, GNOME, macOS): every message enters the
 *                  notification log and shows as a closable toast. The
 *                  toast times out (hovering pauses the timer) and then
 *                  folds into the log, which the notification center
 *                  shows; one that the author must see stays until it is
 *                  closed. Dismissing a toast or a log entry removes the
 *                  message from both. A message may have a title, errors
 *                  of documents with the place of each to go to, and
 *                  details (the errors of TeX, a list of files) in a block
 *                  that scrolls. While the center is open, a new
 *                  message goes to the center only. Messages never block.
 *
 * END HEADER
 */

import type { DocumentError } from "@dts/common/author-message";
import { pathBasename } from "@dzack/pandoc-editor/util/renderer-path-polyfill";

const CONTAINER_ID = "zettlr-toast-container";

/**
 * One labeled action rendered as a real button on the toast (issue #1,
 * review A5): e.g. the committed workspace rename's Undo. A message that
 * names more than one way on has one action for each. The action that the
 * author clicks runs exactly once and dismisses the message; dismissing
 * the message any other way runs none.
 */
export interface ToastAction {
  /** The button label, e.g. 'Undo' */
  label: string;
  /** Runs when (and only when) the button is clicked */
  onAction: () => void;
}

/**
 * One message in the notification log.
 */
export interface NotificationEntry {
  id: number;
  kind: "info" | "error";
  title?: string;
  message: string;
  errors?: readonly DocumentError[];
  details?: string;
  time: Date;
  actions: readonly ToastAction[];
  /** Runs when the message leaves the log without one of its actions */
  onDismiss?: () => void;
}

/**
 * The text of a message as the author copies it.
 */
export function notificationText({
  title,
  message,
  errors = [],
  details,
}: Pick<NotificationEntry, "title" | "message" | "errors" | "details">): string {
  const list = errors.map(({ text, place }) =>
    place === undefined ? text : `${placeName(place)}: ${text}`,
  );
  return [title, message, list.join("\n"), details]
    .filter((part) => part !== undefined && part !== "")
    .join("\n\n");
}

/** The name of a place in a document, as compilers and Vim write it. */
export function placeName({ path, line }: NonNullable<DocumentError["place"]>): string {
  return `${pathBasename(path)}:${line}`;
}

type PlaceOpener = (path: string, line: number) => void;

/** Goes to a line of a document. A window without documents has none. */
let openPlace: PlaceOpener | undefined;

/** Tells the messages how this window goes to a line of a document. */
export function setPlaceOpener(opener: PlaceOpener): void {
  openPlace = opener;
}

/**
 * The errors of a message, one on each line. The place of an error is a
 * button that goes there.
 */
export function renderErrors(errors: readonly DocumentError[]): DocumentFragment {
  const list = document.createDocumentFragment();
  for (const { text, place } of errors) {
    const row = document.createElement("div");
    if (place !== undefined) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = placeName(place);
      button.title = place.path;
      button.disabled = openPlace === undefined;
      button.setAttribute("data-error-place", "");
      button.style.cssText =
        "padding: 0; border: 0; background: transparent; color: inherit; font: inherit; text-decoration: underline; cursor: pointer";
      button.addEventListener("click", () => openPlace?.(place.path, place.line));
      row.append(button, " ");
    }
    row.append(text);
    list.append(row);
  }
  return list;
}

const entries: NotificationEntry[] = [];
const visibleToasts = new Map<number, HTMLElement>();
const listeners = new Set<() => void>();
let nextId = 1;
let centerOpen = false;

function notifyListeners(): void {
  for (const listener of listeners) {
    listener();
  }
}

/**
 * The notification log, oldest first.
 */
export function notificationEntries(): readonly NotificationEntry[] {
  return entries;
}

/**
 * Calls the listener after every change to the log. Returns the
 * unsubscribe function.
 */
export function onNotificationsChanged(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Tells the log whether the notification center is open. Opening the
 * center moves every visible toast into it; while it is open, new messages
 * show in the center and not as toasts.
 */
export function setNotificationCenterOpen(open: boolean): void {
  centerOpen = open;
  if (open) {
    for (const toast of visibleToasts.values()) {
      toast.remove();
    }
    visibleToasts.clear();
  }
}

/** Takes one message from the log and its toast from the screen. */
function remove(id: number): NotificationEntry | undefined {
  visibleToasts.get(id)?.remove();
  visibleToasts.delete(id);
  const index = entries.findIndex((entry) => entry.id === id);
  const [removed] = index === -1 ? [] : entries.splice(index, 1);
  notifyListeners();
  return removed;
}

/**
 * Removes one message from the log and its toast from the screen.
 */
export function dismissNotification(id: number): void {
  remove(id)?.onDismiss?.();
}

/**
 * Removes every message from the log and every toast from the screen.
 */
export function dismissAllNotifications(): void {
  for (const toast of visibleToasts.values()) {
    toast.remove();
  }
  visibleToasts.clear();
  const dismissed = entries.splice(0, entries.length);
  notifyListeners();
  for (const entry of dismissed) {
    entry.onDismiss?.();
  }
}

/**
 * Runs one action of one message, by its position in the actions of the
 * message, and dismisses the message.
 */
export function runNotificationAction(id: number, index: number): void {
  const action = entries.find((entry) => entry.id === id)?.actions[index];
  if (action === undefined) {
    throw new Error(`Notification ${id} has no action ${index}`);
  }
  remove(id);
  action.onAction();
}

/**
 * Copies the message text to the clipboard and reports the result on the
 * button.
 */
export function copyNotificationText(message: string, button: HTMLButtonElement): void {
  void Promise.resolve()
    .then(() => navigator.clipboard.writeText(message))
    .then(
      () => {
        button.textContent = "Copied";
      },
      (error: Error) => {
        button.textContent = `Copy failed: ${error.message}`;
      },
    );
}

/**
 * Returns (creating on first use) the fixed toast container.
 */
function toastContainer(): HTMLElement {
  let container = document.getElementById(CONTAINER_ID);
  if (container === null) {
    container = document.createElement("div");
    container.id = CONTAINER_ID;
    container.style.cssText = [
      "position: fixed",
      "right: 16px",
      "bottom: 36px",
      "z-index: 1000",
      "display: flex",
      "flex-direction: column",
      "gap: 8px",
      "width: min(600px, calc(100vw - 32px))",
    ].join(";");
    document.body.appendChild(container);
  }
  return container;
}

function renderToast(entry: NotificationEntry, timeout: number | "none"): HTMLElement {
  const toast = document.createElement("div");
  toast.className = `zettlr-toast ${entry.kind}`;
  toast.setAttribute("role", "status");
  toast.style.cssText = [
    "display: flex",
    "flex-wrap: wrap",
    "align-items: baseline",
    "gap: 10px",
    "padding: 10px 14px",
    "border-radius: 8px",
    "max-height: 60vh",
    "overflow: auto",
    "user-select: text",
    "-webkit-user-select: text",
    "box-shadow: 0 8px 24px rgba(0, 0, 0, .25)",
    "font: 13px/1.4 system-ui, sans-serif",
    entry.kind === "error"
      ? "background: #5c2a23; color: #f6dedb; border: 1px solid #8a4a40"
      : "background: #2d3136; color: #eef0f2; border: 1px solid #42474d",
  ].join(";");

  const text = document.createElement("span");
  if (entry.title !== undefined) {
    const title = document.createElement("strong");
    title.textContent = entry.title;
    title.style.display = "block";
    text.append(title);
  }
  text.append(entry.message);
  // The text keeps a line of readable length: controls that leave it less
  // go to a row of their own below it.
  text.style.cssText =
    "flex: 1 1 20em; min-width: 0; white-space: pre-wrap; overflow-wrap: anywhere; user-select: text; -webkit-user-select: text";
  toast.append(text);

  if (entry.details !== undefined || entry.errors !== undefined) {
    const details = document.createElement("pre");
    details.append(renderErrors(entry.errors ?? []), entry.details ?? "");
    details.style.cssText =
      "flex: 1 0 100%; order: 1; box-sizing: border-box; max-height: 30vh; margin: 0; padding: 8px; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; font: 12px/1.4 monospace; background: rgba(0, 0, 0, .2); border-radius: 6px";
    toast.append(details);
  }

  const controls = document.createElement("span");
  controls.style.cssText =
    "display: flex; flex: 0 0 auto; align-items: baseline; gap: 10px; margin-left: auto";
  toast.append(controls);

  if (entry.kind === "error") {
    const copy = document.createElement("button");
    copy.type = "button";
    copy.textContent = "Copy";
    copy.setAttribute("data-toast-copy", "");
    copy.style.cssText =
      "flex: 0 0 auto; padding: 3px 10px; color: inherit; background: transparent; border: 1px solid currentColor; border-radius: 6px; cursor: pointer; font: inherit";
    copy.addEventListener("click", () => {
      copyNotificationText(notificationText(entry), copy);
    });
    controls.append(copy);
  }

  for (const [index, action] of entry.actions.entries()) {
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("data-toast-action", "");
    button.textContent = action.label;
    button.style.cssText = [
      "flex: 0 0 auto",
      "padding: 3px 10px",
      "color: inherit",
      "background: rgba(255, 255, 255, .08)",
      "border: 1px solid currentColor",
      "border-radius: 6px",
      "font: inherit",
      "cursor: pointer",
    ].join(";");
    button.addEventListener("click", () => {
      runNotificationAction(entry.id, index);
    });
    controls.append(button);
  }

  // A press on a button leaves the keyboard in the document: the toast
  // goes away with its buttons, and a focus in it would go nowhere.
  controls.addEventListener("mousedown", (event) => {
    event.preventDefault();
  });

  const close = document.createElement("button");
  close.type = "button";
  close.textContent = "✕";
  close.setAttribute("aria-label", "Dismiss");
  close.style.cssText =
    "flex: 0 0 auto; opacity: .7; color: inherit; background: transparent; border: 0; cursor: pointer; font: inherit";
  close.addEventListener("click", () => {
    dismissNotification(entry.id);
  });
  controls.append(close);

  // At the timeout the toast folds into the notification center: it leaves
  // the screen, and its entry stays in the log.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const fold = (): void => {
    toast.remove();
    visibleToasts.delete(entry.id);
  };
  const startTimer = (): void => {
    if (timeout !== "none") {
      timer = setTimeout(fold, timeout);
    }
  };
  toast.addEventListener("mouseenter", () => {
    clearTimeout(timer);
  });
  toast.addEventListener("mouseleave", startTimer);
  startTimer();

  return toast;
}

/** A message for the notification log. */
export interface Notification
  extends Pick<NotificationEntry, "message" | "title" | "errors" | "details" | "onDismiss"> {
  kind?: NotificationEntry["kind"];
  actions?: readonly ToastAction[];
  /** The time that the toast is on the screen, in ms; "none" until the author closes it */
  timeout?: number | "none";
  /** False for a message that only the log gets */
  toast?: boolean;
}

/**
 * Adds one message to the notification log and, while the notification
 * center is closed, shows it as a toast. The text stays selectable.
 *
 * @return  {number}  The message, for `dismissNotification`
 */
export function showNotification({
  kind = "info",
  actions = [],
  timeout = 6000,
  toast = true,
  ...content
}: Notification): number {
  const entry: NotificationEntry = { ...content, id: nextId++, kind, time: new Date(), actions };
  entries.push(entry);
  if (toast && !centerOpen) {
    const element = renderToast(entry, timeout);
    visibleToasts.set(entry.id, element);
    toastContainer().appendChild(element);
  }
  notifyListeners();
  return entry.id;
}

/**
 * Shows a message that is one text (`showNotification`).
 *
 * @param   {string}                     message  The message to show
 * @param   {'info'|'error'}             kind     The visual severity
 * @param   {number}                     timeout  Toast display time in ms
 * @param   {ToastAction[]}              actions  The labeled action buttons
 *
 * @return  {number}                              The message, for `dismissNotification`
 */
export default function showToast(
  message: string,
  kind: "info" | "error" = "info",
  timeout = 6000,
  ...actions: ToastAction[]
): number {
  return showNotification({ message, kind, timeout, actions });
}
