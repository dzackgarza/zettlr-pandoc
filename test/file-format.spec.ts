/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        File format specs
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The text and the format of a file: whatever bytes a file
 *                  has, the text of the application gives them back with the
 *                  format that it was read with (#308).
 *
 * END HEADER
 */

import { strict as assert } from "assert";
import {
  decodeFile,
  encodeFile,
  UnencodableTextError,
} from "source/app/service-providers/fsal/util/file-format";
import type { FileFormat } from "source/types/common/fsal";

const TEXT = "# Café\n\nNaïve.\n";
const latin1 = (text: string): Buffer => Buffer.from(text, "latin1");
const utf16be = (text: string): Buffer => Buffer.from(text, "utf16le").swap16();

const FILES: Array<{ name: string; bytes: Buffer; text: string; format: FileFormat }> = [
  {
    name: "UTF-8",
    bytes: Buffer.from(TEXT, "utf8"),
    text: TEXT,
    format: { encoding: "utf-8", bom: false, linefeed: "\n" },
  },
  {
    name: "UTF-8 with a byte order mark, CRLF and no newline at its end",
    bytes: Buffer.from("\uFEFF# Café\r\n\r\n\tNaïve.", "utf8"),
    text: "# Café\n\n\tNaïve.",
    format: { encoding: "utf-8", bom: true, linefeed: "\r\n" },
  },
  {
    name: "UTF-16 LE",
    bytes: Buffer.from(`\uFEFF${TEXT}𝔽`, "utf16le"),
    text: `${TEXT}𝔽`,
    format: { encoding: "utf-16le", bom: true, linefeed: "\n" },
  },
  {
    name: "UTF-16 BE with CRLF",
    bytes: utf16be("\uFEFFa\r\né\r\n"),
    text: "a\né\n",
    format: { encoding: "utf-16be", bom: true, linefeed: "\r\n" },
  },
  {
    name: "ISO-8859-1",
    bytes: latin1(TEXT),
    text: TEXT,
    format: { encoding: "iso-8859-1", bom: false, linefeed: "\n" },
  },
  {
    name: "Windows-1252 with CRLF",
    bytes: latin1("\x93Caf\xE9\x94 \x96 5 \x80\r\n"),
    text: "“Café” – 5 €\n",
    format: { encoding: "windows-1252", bom: false, linefeed: "\r\n" },
  },
  {
    name: "an empty file",
    bytes: Buffer.alloc(0),
    text: "",
    format: { encoding: "utf-8", bom: false, linefeed: "\n" },
  },
];

describe("The format of a file", function () {
  for (const { name, bytes, text, format } of FILES) {
    it(`gives the bytes of ${name} back`, function () {
      const file = decodeFile(bytes);
      assert.deepEqual(file, { text, format });
      assert.deepEqual(encodeFile(file.text, file.format), bytes);
    });
  }

  it("gives any bytes that are not UTF-8 back", function () {
    const every = Buffer.from([...Array(256).keys()].filter((byte) => byte !== 13));
    const file = decodeFile(every);
    assert.deepEqual(encodeFile(file.text, file.format), every);
    // An odd number of bytes is no UTF-16, whatever they begin with.
    const odd = Buffer.from([0xff, 0xfe, 0x41]);
    const { text, format } = decodeFile(odd);
    assert.deepEqual(encodeFile(text, format), odd);
  });

  it("refuses a character that the encoding of the file lacks", function () {
    const { text, format } = decodeFile(latin1(TEXT));
    assert.throws(
      () => encodeFile(`${text}Let 𝔽 be a field.\n`, format),
      (error: unknown) =>
        error instanceof UnencodableTextError && error.character === "𝔽" && error.line === 4,
    );
  });
});
