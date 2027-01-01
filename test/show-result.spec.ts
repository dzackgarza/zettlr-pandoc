/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Specs of showResult
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The result of an act opens by itself for an author who
 *                  waits for it, and waits in a message for one who has done
 *                  something else since.
 *
 * END HEADER
 */

import type { AuthorMessage } from "@dts/common/author-message";
import { strict as assert } from "assert";
import { showResult } from "source/app/util/show-result";

describe("The result of an act", function () {
  async function opens(
    now: number,
    answer: string | undefined,
  ): Promise<{ opened: number; shown: AuthorMessage[] }> {
    const shown: AuthorMessage[] = [];
    let opened = 0;
    await showResult(
      {
        windows: {
          authorActedSince: (acts) => acts !== now,
          showMessage: async (message) => {
            shown.push(message);
            return answer;
          },
        },
      },
      3,
      {
        title: "File a.md has been exported",
        message: "/tmp/a.pdf",
        action: "Open",
        open: () => {
          opened++;
        },
      },
    );
    return { opened, shown };
  }

  it("opens when the author has done nothing since", async function () {
    assert.deepEqual(await opens(3, undefined), { opened: 1, shown: [] });
  });

  it("waits in a message when the author has typed on, and opens on its button", async function () {
    const message = {
      kind: "info",
      title: "File a.md has been exported",
      message: "/tmp/a.pdf",
      actions: ["Open"],
    };
    assert.deepEqual(await opens(4, "Open"), { opened: 1, shown: [message] });
    assert.deepEqual(await opens(4, undefined), { opened: 0, shown: [message] });
  });
});
