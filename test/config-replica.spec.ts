/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        ConfigReplica tests
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The copy of the configuration in a window shows the value
 *                  that the window wrote, in whichever order the answer of the
 *                  main process and its update arrive (#260).
 *
 * END HEADER
 */

import "./headless-electron-harness.cjs";
import { strict as assert } from "node:assert";
import type { ConfigRevision } from "source/app/service-providers/config";
import { getConfigTemplate } from "source/app/service-providers/config/get-config-template";
import { ConfigReplica } from "source/common/modules/preload/config-replica";

const at = (revision: number, darkMode: boolean): ConfigRevision => ({
  config: { ...getConfigTemplate("en-US"), darkMode },
  revision,
});

describe("The configuration copy of a window", function () {
  let update: (update: ConfigRevision) => void;
  let answer: { refusal: string | null; revision: number };
  let replica: ConfigReplica;

  beforeEach(async function () {
    replica = new ConfigReplica({
      read: async () => at(3, false),
      write: async () => answer,
      onUpdate: (listener) => {
        update = listener;
      },
    });
    await replica.loaded();
  });

  it("keeps a saved value while its update is on the way", async function () {
    answer = { refusal: null, revision: 5 };
    assert.equal(await replica.submit("darkMode", true), null);
    assert.equal(replica.get("darkMode"), true, "after the answer");
    update(at(4, false));
    assert.equal(replica.get("darkMode"), true, "after the update of an earlier change");
    update(at(5, true));
    assert.equal(replica.get("darkMode"), true, "after its own update");
    update(at(6, false));
    assert.equal(replica.get("darkMode"), false, "after a later change");
  });

  it("lets a later change win when the updates arrive before the answer", async function () {
    answer = { refusal: null, revision: 5 };
    const saved = replica.submit("darkMode", true);
    update(at(5, true));
    update(at(6, false));
    await saved;
    assert.equal(replica.get("darkMode"), false);
  });

  it("shows the old value after a refusal", async function () {
    answer = { refusal: "not a Boolean", revision: 3 };
    const refused = replica.submit("darkMode", "yes");
    assert.equal(replica.get("darkMode"), "yes");
    assert.equal(await refused, "not a Boolean");
    assert.equal(replica.get("darkMode"), false);
  });

  it("keeps an update that arrives before the first read", async function () {
    const late = new ConfigReplica({
      read: async () => at(3, false),
      write: async () => answer,
      onUpdate: (listener) => listener(at(4, true)),
    });
    await late.loaded();
    assert.equal(late.get("darkMode"), true);
  });
});
