/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains: the hooks of each spec file of the assembled-app suite
 * CVM-Role: Test
 * Maintainer: D. Zack Garza
 * License: GNU GPL v3
 *
 * Description: The lanes runner loads this file before each spec file
 *              (`--file`, `run-lanes.ts`). Its hooks are hooks of the root
 *              suite, so they hold for each test of the file and need no
 *              line in a spec.
 *
 *              A failed test gets a screenshot of each open window, which
 *              the artifacts of the file keep, and so does a hook that
 *              failed before a test (`shutdown` takes it, while the windows
 *              are open); a file that keeps no
 *              artifacts itself gets a directory for them. A file fails when a window
 *              of an app that it started reported an error that no test
 *              of the file provokes: a console error, an uncaught
 *              exception or a dialog. A spec of a failure declares what it
 *              provokes with `provokesRendererEvents`.
 *
 *              A native dialog of the main process is no window of a page.
 *              A test fails when such a dialog is on the screen after it:
 *              no test answered it. A file whose test leaves a dialog for
 *              a later test declares it with `leavesNativeDialogs`.
 *
 *              A test fails too when a visible editor has no text and no
 *              unsaved change while the file of its tab has text: the
 *              empty buffer of #44.
 *
 * END HEADER
 */

import { strict as assert } from "node:assert";
import {
  captureFailedTest,
  emptyEditorsOfFilesWithText,
  keepUnansweredDialog,
  preserveUnwrittenFailures,
  unprovokedRendererEventsOfFile,
  watchHooksOf,
} from "./electron-app";
import { captureWindow, unansweredNativeDialogs } from "./native-dialog";

/** The spec file whose tests and suites the root suite has. */
let specFile: string | undefined;

before(function () {
  const root = this.test?.parent;
  assert.ok(root !== undefined, "the hook of the root suite has its suite");
  watchHooksOf(root);
  // This file adds hooks only, so each test and each suite of the root
  // suite is of the spec file. A hook that fails before a test leaves no
  // test to ask for its file.
  specFile = [...root.tests, ...root.suites].find((entry) => entry.file !== undefined)?.file;
  assert.ok(specFile !== undefined, "a test or a suite of the root suite names the spec file");
});

afterEach(async function () {
  const test = this.currentTest;
  assert.ok(test !== undefined, "the hook after a test has its test");
  if (test.state === "failed") {
    await captureFailedTest(test.fullTitle());
  }
  const dialogs = await unansweredNativeDialogs();
  for (const dialog of dialogs) {
    keepUnansweredDialog(test.fullTitle(), dialog.title, await captureWindow(dialog.window));
  }
  assert.deepEqual(
    dialogs.map((dialog) => dialog.title),
    [],
    "a native dialog that no test of this file answered is on the screen after the test",
  );
  assert.deepEqual(
    await emptyEditorsOfFilesWithText(),
    [],
    "a visible editor has no text while its file has text, after the test",
  );
});

after(async function () {
  if (specFile !== undefined) {
    await preserveUnwrittenFailures(specFile);
  }
  assert.deepEqual(
    unprovokedRendererEventsOfFile(),
    [],
    "a window of the app reported an error that no test of this file provokes",
  );
});
