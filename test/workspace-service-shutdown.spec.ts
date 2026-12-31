/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Tests of the shutdown of the workspace service
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The main process asks for the shutdown over a real message
 *                  channel, and the providers are the dictionaries of three
 *                  data directories on the disk.
 *
 * END HEADER
 */

import { strict as assert } from "node:assert";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createPortConnection } from "@common/workspace-connection/port-connection";
import { type PortEnd, pagePortEnd } from "@common/workspace-connection/port-end";
import { ShutdownRequest } from "@dts/workspace-service/host";
import { getConfigTemplate } from "source/app/service-providers/config/get-config-template";
import { Dictionaries } from "source/workspace-service/dictionary";
import { MainProcess } from "source/workspace-service/main-process";
import { ServiceConfig } from "source/workspace-service/service-config";
import { answerShutdown } from "source/workspace-service/service-provider";
import { ServiceRegistry } from "source/workspace-service/service-registry";
import type { MessageConnection } from "vscode-jsonrpc";

describe("The shutdown of the workspace service", function () {
  let root: string;
  let ends: PortEnd[];
  let service: MessageConnection;
  let mainProcess: MessageConnection;

  beforeEach(async function () {
    root = await mkdtemp(path.join(os.tmpdir(), "zettlr-shutdown-"));
    const { port1, port2 } = new MessageChannel();
    ends = [pagePortEnd(port1), pagePortEnd(port2)];
    service = createPortConnection(ends[0]);
    mainProcess = createPortConnection(ends[1]);
    mainProcess.listen();
  });

  afterEach(async function () {
    for (const end of ends) {
      end.close();
    }
    await rm(root, { recursive: true });
  });

  /** The dictionaries whose user dictionary is in the directory `name`. */
  function dictionariesIn(name: string): Dictionaries {
    return new Dictionaries(
      new MainProcess(service),
      new ServiceConfig(getConfigTemplate("en-US")),
      new ServiceRegistry(),
      path.join(root, name),
      root,
      [],
    );
  }

  it("writes what a provider holds after others failed, and answers with each failure", async function () {
    await mkdir(path.join(root, "present"));
    // The directories of the first two do not exist, so their writes fail.
    const providers = ["missing-1", "missing-2", "present"].map(dictionariesIn);
    answerShutdown(service, providers);
    service.listen();

    await assert.rejects(mainProcess.sendRequest(ShutdownRequest), ({ message }: Error) => {
      const causes = message.split("\n");
      assert.equal(causes.length, 2, message);
      assert.ok(causes[0].includes(path.join(root, "missing-1")), message);
      assert.ok(causes[1].includes(path.join(root, "missing-2")), message);
      return true;
    });
    assert.equal(await readFile(path.join(root, "present", "user.dic"), "utf8"), "Zettlr");
  });

  it("answers after the write of the user dictionary that already ran", async function () {
    await mkdir(path.join(root, "present"));
    const dictionaries = dictionariesIn("present");
    answerShutdown(service, [dictionaries]);
    service.listen();

    dictionaries.add("Enriques");
    dictionaries.add("Coxeter");
    await mainProcess.sendRequest(ShutdownRequest);
    assert.equal(
      await readFile(path.join(root, "present", "user.dic"), "utf8"),
      "Zettlr\nEnriques\nCoxeter",
    );
  });
});
