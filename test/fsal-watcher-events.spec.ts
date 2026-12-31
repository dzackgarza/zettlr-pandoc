/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        FSAL watcher event tests
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The FSAL turns the events of its file watcher into the
 *                  events that it publishes. These tests run the real FSAL
 *                  and its real watcher over a directory on disk.
 *
 * END HEADER
 */

import "./headless-electron-harness.cjs";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { appendFile, chmod, mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { LogLevel, type LogMessage } from "source/app/service-providers/log";
import type { IndexEvent } from "source/workspace-service/workspace-index/indexed-file";
import writeFileAtomic from "write-file-atomic";
import { type BootedWorkspace, bootFilteredFsal, bootFsal } from "./fsal-seam";
import { invokeMain } from "./main-ipc";

/** The log that a window reads from the log provider of the FSAL. */
async function readLog(): Promise<LogMessage[]> {
  return await invokeMain("log-provider", { command: "retrieve-log-chunk", nextIndex: 0 });
}

/** The path of an event, whichever shape the event has. */
function eventPath(payload: IndexEvent): string {
  return "path" in payload ? payload.path : payload.descriptor.path;
}

describe("FSAL watcher events", function () {
  let root: string;
  let document: string;
  let booted: BootedWorkspace;
  const published: IndexEvent[] = [];

  before(async function () {
    root = await mkdtemp(path.join(tmpdir(), "zettlr-fsal-watcher-"));
    document = path.join(root, "note.md");
    await writeFile(document, "# Note\n");

    booted = await bootFsal(root);
    booted.index.onEvents((events) => published.push(...events));
  });

  after(async function () {
    await booted.shutdown();
  });

  it("logs no error for a file that is gone when its event arrives", async function () {
    // write-file-atomic writes `note.md.<number>` beside the document and
    // renames it over the document. The watcher reports add and change for
    // that name after the rename took the file away.
    const temporaryName = /note\.md\.\d+$/;
    const sawTemporaryFile = (): boolean =>
      published.some(
        (payload) => payload.event === "unlink" && temporaryName.test(eventPath(payload)),
      );
    const sawDocumentChange = (): boolean =>
      published.some((payload) => payload.event === "change" && eventPath(payload) === document);

    // The watcher reports nothing before its first scan ends, so the write
    // repeats until the FSAL publishes its events.
    const deadline = Date.now() + 20_000;
    let writes = 0;
    while (!(sawTemporaryFile() && sawDocumentChange()) && Date.now() < deadline) {
      writes += 1;
      await writeFileAtomic(document, `# Note\n\nWrite ${writes}.\n`);
      await sleep(250);
    }
    assert.ok(sawTemporaryFile(), "the FSAL must publish the removal of the temporary file");
    assert.ok(sawDocumentChange(), "the FSAL must publish the change of the document");

    const errors = (await readLog()).filter((entry) => entry.level === LogLevel.error);
    assert.deepEqual(
      errors.map((entry) => entry.message),
      [],
    );
  });

  it("reports a write of a watched file as a change, and never as a removal", async function () {
    // The documents provider watches the file of each tab with a watchdog of
    // its own, and closes the tabs of a file that is reported as removed.
    const watchdog = booted.fsal.getWatchdog();
    const reported: string[] = [];
    watchdog.on("change", (event, reportedPath) => {
      if (reportedPath === document) {
        reported.push(event);
      }
    });
    watchdog.watchPath(document);

    // The watcher reports nothing before its first scan ends, so the write
    // repeats until the watcher reports it.
    const deadline = Date.now() + 20_000;
    let writes = 0;
    while (!reported.includes("change") && Date.now() < deadline) {
      writes += 1;
      await booted.fsal.writeTextFile(document, `# Note\n\nSave ${writes}.\n`);
      await sleep(250);
    }
    // Five more saves, and the time for their events to arrive.
    for (let save = 1; save <= 5; save++) {
      await booted.fsal.writeTextFile(document, `# Note\n\nLate save ${save}.\n`);
      await sleep(100);
    }
    await sleep(500);
    await watchdog.shutdown();

    assert.ok(reported.includes("change"), "a write is reported as a change");
    // The first event is the file as the watcher found it.
    assert.deepEqual(
      reported.filter((event) => event !== "change"),
      ["add"],
      "no write is reported as another event",
    );
  });

  it("reports a rename over a watched file as a removal of the source only", async function () {
    // A rename of the file of one tab onto the file of another tab: the
    // documents provider moves the document to the target, and a removal
    // that the watcher reported for the target would close it there.
    const source = path.join(root, "source.md");
    const target = path.join(root, "target.md");
    await writeFile(source, "# Source\n");
    await writeFile(target, "# Target\n");
    const watchdog = booted.fsal.getWatchdog();
    const reported: Array<[string, string]> = [];
    watchdog.on("change", (event, reportedPath) => {
      reported.push([event, reportedPath]);
    });
    watchdog.watchPath(source);
    watchdog.watchPath(target);

    // The watcher reports nothing before its first scan ends, so the write
    // repeats until the watcher reports it for each file.
    const sawChange = (filePath: string): boolean =>
      reported.some(([event, reportedPath]) => event === "change" && reportedPath === filePath);
    const deadline = Date.now() + 20_000;
    let writes = 0;
    while (!(sawChange(source) && sawChange(target)) && Date.now() < deadline) {
      writes += 1;
      await writeFile(source, `# Source\n\nWrite ${writes}.\n`);
      await writeFile(target, `# Target\n\nWrite ${writes}.\n`);
      await sleep(250);
    }
    assert.ok(sawChange(source) && sawChange(target), "the watcher follows both files");

    await rename(source, target);
    const removalDeadline = Date.now() + 10_000;
    const removals = (): string[] =>
      reported.filter(([event]) => event === "unlink").map(([, reportedPath]) => reportedPath);
    while (removals().length === 0 && Date.now() < removalDeadline) {
      await sleep(100);
    }
    // The time for a late event of the target.
    await sleep(1_000);
    await watchdog.shutdown();

    assert.deepEqual(removals(), [source], "the source is reported as removed, the target is not");
  });

  it("follows the named files of a folder after one of them went, and hears it return", async function () {
    // The tabs of three files of one folder. Another program renames them
    // one after the other; the provider states its list after each event.
    const folder = path.join(root, "followed");
    await mkdir(folder);
    const files = ["a.md", "b.md", "c.md"].map((name) => path.join(folder, name));
    for (const file of files) {
      await writeFile(file, "# File\n");
    }
    const watchdog = booted.fsal.getWatchdog();
    const reported: Array<[string, string]> = [];
    watchdog.on("change", (event, reportedPath) => {
      reported.push([event, reportedPath]);
      watchdog.watchOnly(new Set(files));
    });
    watchdog.watchOnly(new Set(files));

    async function waitFor(event: string, file: string, act: () => Promise<void>): Promise<void> {
      reported.length = 0;
      const deadline = Date.now() + 10_000;
      await act();
      while (!reported.some(([name, at]) => name === event && at === file)) {
        assert.ok(Date.now() < deadline, `no "${event}" for ${path.basename(file)}`);
        await sleep(50);
      }
    }

    try {
      // The watcher reports nothing before its first scan ends.
      await sleep(1_000);
      for (const file of files) {
        await waitFor("unlink", file, async () => await rename(file, `${file}.away`));
      }
      for (const file of files) {
        await waitFor("add", file, async () => await rename(`${file}.away`, file));
      }
      await waitFor("change", files[1], async () => await writeFile(files[1], "# Changed\n"));
      await waitFor("unlink", files[1], async () => await rename(files[1], `${files[1]}.away`));

      // A file that left the list is not reported.
      watchdog.watchOnly(new Set([files[0]]));
      reported.length = 0;
      await writeFile(files[2], "# Not followed\n");
      await sleep(500);
      assert.deepEqual(reported, []);
    } finally {
      await watchdog.shutdown();
    }
  });

  it("reports a file that is written in steps when the last step is there", async function () {
    // Another program empties the file and writes it a moment later, or
    // writes a long text in parts. The documents provider reads the file when
    // the watchdog reports it.
    const written = path.join(root, "written.md");
    await writeFile(written, "# Before\n");
    const watchdog = booted.fsal.getWatchdog();
    let read: string[] = [];
    watchdog.on("change", (event, reportedPath) => {
      if (event === "change" && reportedPath === written) {
        read.push(readFileSync(written, "utf-8"));
      }
    });
    watchdog.watchPath(written);
    try {
      // The watcher reports nothing before its first scan ends.
      await sleep(1_000);
      for (const wait of [0, 5, 20, 45, 100]) {
        read = [];
        const text = `# After ${wait}\n`;
        await writeFile(written, "");
        await sleep(wait);
        await writeFile(written, text);
        await sleep(600);
        assert.deepEqual(read, [text], `the file is written ${wait} ms after it was emptied`);
      }

      read = [];
      const parts = Array.from({ length: 30 }, (_, part) => `Part ${part} of the text.\n`);
      await writeFile(written, "");
      for (const part of parts) {
        await appendFile(written, part);
        await sleep(10);
      }
      await sleep(600);
      assert.deepEqual(read, [parts.join("")], "a text that is written in parts is read once");
    } finally {
      await watchdog.shutdown();
    }
  });

  it("gives the text of the second of two writes that follow each other at once", async function () {
    // A workspace edit that fails writes a file and then writes its old
    // text back (#6). chokidar reports one change of a path in 50 ms and
    // drops the others, so the second write has no event of its own.
    const burst = path.join(root, "burst.md");
    await writeFile(burst, "# Burst\n\nStart #ready.\n");
    const sawChange = (): boolean =>
      published.some((payload) => payload.event === "change" && eventPath(payload) === burst);
    const deadline = Date.now() + 20_000;
    let writes = 0;
    while (!sawChange() && Date.now() < deadline) {
      writes += 1;
      await writeFileAtomic(burst, `# Burst\n\nWrite ${writes} #ready.\n`);
      await sleep(250);
    }
    assert.ok(sawChange(), "the FSAL must publish the change of the file");
    await sleep(500);

    await writeFileAtomic(burst, "# Burst\n\nEdited #edited.\n");
    await writeFileAtomic(burst, "# Burst\n\nRestored #restored.\n");
    // The time for each event of the two writes.
    await sleep(1_000);

    const descriptor = await booted.descriptorOf(burst);
    assert.equal(descriptor.type, "file");
    assert.deepEqual(descriptor.type === "file" ? descriptor.tags : [], ["restored"]);
    const lastPublished = published.filter(
      (payload) => payload.event === "change" && eventPath(payload) === burst,
    );
    const last = lastPublished[lastPublished.length - 1];
    assert.deepEqual(
      last !== undefined && "descriptor" in last && last.descriptor.type === "file"
        ? last.descriptor.tags
        : [],
      ["restored"],
      "the last published change carries the text of the second write",
    );
  });
});

describe("A workspace that another program writes to while the application starts", function () {
  it("lists each file as it was written last, and no file that is gone", async function () {
    const root = await mkdtemp(path.join(tmpdir(), "zettlr-fsal-first-scan-"));
    const chapters = Array.from({ length: 300 }, (_, at) => path.join(root, `chapter-${at}`));
    for (const chapter of chapters) {
      await mkdir(chapter);
      await writeFile(path.join(chapter, "draft.md"), "# Draft\n");
      await writeFile(path.join(chapter, "old.md"), "# Old\n");
    }

    const booting = bootFsal(root);
    const added: string[] = [];
    for (const chapter of chapters) {
      const lemma = path.join(chapter, "lemma.md");
      await writeFile(lemma, "# Lemma\n");
      await writeFile(path.join(chapter, "draft.md"), "# Draft\n\nWritten #again.\n");
      await rm(path.join(chapter, "old.md"));
      added.push(lemma);
      await sleep(5);
    }
    const booted = await booting;
    try {
      const outdated = async (): Promise<string[]> => {
        const listed = new Map((await booted.indexed()).map((file) => [file.path, file]));
        return [
          ...[...listed.keys()].filter((listedPath) => listedPath.endsWith("old.md")),
          ...added.filter((lemma) => !listed.has(lemma)),
          ...chapters
            .map((chapter) => path.join(chapter, "draft.md"))
            .filter((draft) => {
              const file = listed.get(draft);
              return file?.type !== "file" || !file.tags.includes("again");
            }),
        ];
      };
      const deadline = Date.now() + 20_000;
      while ((await outdated()).length > 0 && Date.now() < deadline) {
        await sleep(100);
      }
      assert.deepEqual(await outdated(), []);
    } finally {
      await booted.shutdown();
    }
  });
});

describe("FSAL watcher events with the file filters on", function () {
  let chapter: string;
  let booted: BootedWorkspace;
  const published: IndexEvent[] = [];

  before(async function () {
    const root = await mkdtemp(path.join(tmpdir(), "zettlr-fsal-watcher-filtered-"));
    chapter = path.join(root, "chapter");
    await mkdir(chapter);
    await writeFile(path.join(chapter, "draft.md"), "# Draft\n");

    booted = await bootFilteredFsal(root);
    booted.index.onEvents((events) => published.push(...events));
  });

  after(async function () {
    await booted.shutdown();
  });

  it("publishes a change of a subfolder with the settings that were written", async function () {
    // The watcher reports a change of `.ztr-directory` as a change of its
    // folder. A window sorts the rows of a folder with the settings of the
    // descriptor that this event carries. The folder has no file type: the
    // file filters must judge it as a folder.
    const publishedSorting = (): string[] =>
      published.flatMap((payload) =>
        payload.event === "change" &&
        payload.descriptor.path === chapter &&
        payload.descriptor.type === "directory"
          ? [payload.descriptor.settings.sorting]
          : [],
      );

    // The watcher reports nothing before its first scan ends, so the write
    // repeats until the FSAL publishes the change of the folder.
    const deadline = Date.now() + 20_000;
    let writes = 0;
    while (!publishedSorting().includes("name-down") && Date.now() < deadline) {
      writes += 1;
      const sorting = writes % 2 === 0 ? "name-up" : "name-down";
      await booted.fsal.setDirectorySetting(await booted.fsal.getAnyDirectoryDescriptor(chapter), {
        sorting,
      });
      await sleep(250);
    }
    assert.ok(
      publishedSorting().includes("name-down"),
      "the FSAL publishes the folder with the sort that was written",
    );
  });

  it("publishes the last of the settings that the author chooses one after the other", async function () {
    for (const projectFilter of ["included", "omitted", "all", "omitted"] as const) {
      const folder = await booted.fsal.getAnyDirectoryDescriptor(chapter);
      await booted.fsal.setDirectorySetting(folder, {
        explorer: { ...folder.settings.explorer, projectFilter },
      });
    }
    // The time for each event of the writes.
    await sleep(1_000);

    const last = published
      .flatMap((payload) => ("descriptor" in payload ? [payload.descriptor] : []))
      .findLast((descriptor) => descriptor.path === chapter);
    assert.equal(
      last?.type === "directory" ? last.settings.explorer.projectFilter : undefined,
      "omitted",
    );
  });

  it("keeps a folder whose content the filesystem refuses, with the cause, and lists its files again", async function () {
    const untilIndexed = async (holds: () => Promise<boolean>, what: string): Promise<void> => {
      const deadline = Date.now() + 20_000;
      while (!(await holds())) {
        assert.ok(Date.now() < deadline, what);
        await sleep(100);
      }
    };
    const indexedPaths = async (): Promise<string[]> =>
      (await booted.indexed()).map((descriptor) => descriptor.path);
    const lemma = path.join(chapter, "lemma.md");
    await writeFile(lemma, "# Lemma\n");
    await untilIndexed(
      async () => (await indexedPaths()).includes(lemma),
      "the index lists the file of the folder",
    );

    await chmod(chapter, 0o000);
    try {
      await untilIndexed(
        async () => !(await indexedPaths()).includes(lemma),
        "the index drops the file that nothing can reach",
      );
      const refused = await booted.descriptorOf(chapter);
      assert.ok((await indexedPaths()).includes(chapter), "the folder is still there");
      assert.deepEqual(
        refused.type === "directory" ? refused.metadataProblems.map(({ source }) => source) : null,
        ["directory"],
        "its descriptor names the refusal",
      );
    } finally {
      await chmod(chapter, 0o755);
    }
    await untilIndexed(
      async () =>
        (await indexedPaths()).includes(lemma) &&
        (await booted.indexed()).some(
          (descriptor) =>
            descriptor.path === chapter &&
            descriptor.type === "directory" &&
            descriptor.metadataProblems.length === 0,
        ),
      "the index lists the folder and its file again",
    );
  });
});
