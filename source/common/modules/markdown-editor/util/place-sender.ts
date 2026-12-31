/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        PlaceSender
 * CVM-Role:        Utility function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Sends the place of the author in a document to main when the
 *                  author rests at it, and at once before the window acts on
 *                  the panes: another pane then opens the document at this
 *                  place.
 *
 * END HEADER
 */

/** The time that the author rests at a place before it is sent, in milliseconds. */
const REST = 500;

/** The senders whose place main does not have yet. */
const waiting = new Set<PlaceSender>();

export class PlaceSender {
  private timeout: ReturnType<typeof setTimeout> | undefined;
  private ended = false;

  /** @param {() => void} send Sends the present place. It calls `cancel`. */
  constructor(readonly send: () => void) {}

  /** The author moved: the place goes out when they rest. */
  schedule(): void {
    if (this.ended) {
      return;
    }
    clearTimeout(this.timeout);
    this.timeout = setTimeout(this.send, REST);
    waiting.add(this);
  }

  /** The present place is out, or there is none. */
  cancel(): void {
    clearTimeout(this.timeout);
    waiting.delete(this);
  }

  /** The document closed. */
  end(): void {
    this.cancel();
    this.ended = true;
  }
}

/** Sends the places of the editors of this window that main does not have yet. */
export function sendPlaces(): void {
  for (const sender of [...waiting]) {
    sender.send();
  }
}

window.addEventListener("pagehide", sendPlaces);
