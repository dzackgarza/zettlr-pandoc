/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains: the names of the record that the lanes runner keeps of a spec file
 * CVM-Role: Test
 * Maintainer: D. Zack Garza
 * License: GNU GPL v3
 *
 * Description: The lanes runner (`run-lanes.ts`) gives each spec file a
 *              directory for its record and names it in the environment of
 *              the file. The harness of the file (`electron-app.ts`) names
 *              each fixture that it makes in one file of that directory.
 *              This module has the two names, for both sides.
 *
 * END HEADER
 */

/** The environment variable with the record directory of the spec file. */
export const RECORD_DIRECTORY_VARIABLE = "E2E_RECORD_DIRECTORY";

/** The file of a record with the directory of each fixture, one on a line. */
export const FIXTURES_OF_RECORD = "fixtures.txt";
