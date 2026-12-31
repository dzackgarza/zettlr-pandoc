/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Text of a file and its format
 * CVM-Role:        Utility functions
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The application holds each text with LF line ends and
 *                  without a byte order mark. A file of the author has an
 *                  encoding, a byte order mark and line ends of its own, and
 *                  a write gives them back to it, as Vim does with
 *                  `fileencoding`, `bomb` and `fileformat`. The encoding is
 *                  the first one of Vim's list
 *                  `fileencodings=ucs-bom,utf-8,latin1` that gives the bytes
 *                  of the file back.
 *
 * END HEADER
 */

import { ENCODING_NAMES } from "@common/util/encoding-names";
import type { FileEncoding, FileFormat } from "@dts/common/fsal";
import { isUtf8 } from "buffer";
import { extractLinefeed } from "./extract-linefeed";

/** The format of a new file. */
export const NEW_FILE_FORMAT: Readonly<FileFormat> = {
  encoding: "utf-8",
  bom: false,
  linefeed: "\n",
};

const BYTE_ORDER_MARK = "\uFEFF";

/**
 * The characters of the bytes 0x80 to 0x9F in Windows-1252
 * (https://encoding.spec.whatwg.org/index-windows-1252.txt). In ISO-8859-1
 * these bytes are control characters, which no text has, and the other bytes
 * are the same in both.
 */
const WINDOWS_1252 =
  "\u20AC\x81\u201A\u0192\u201E\u2026\u2020\u2021\u02C6\u2030\u0160\u2039\u0152\x8D\u017D\x8F" +
  "\x90\u2018\u2019\u201C\u201D\u2022\u2013\u2014\u02DC\u2122\u0161\u203A\u0153\x9D\u017E\u0178";

/** A text has a character that the encoding of its file does not have. */
export class UnencodableTextError extends Error {
  constructor(
    public readonly character: string,
    /** The line of the character, from 1. */
    public readonly line: number,
    public readonly encoding: FileEncoding,
  ) {
    super(
      `${ENCODING_NAMES[encoding]} has no character for "${character}", which is in line ${line} of the text.`,
    );
    this.name = "UnencodableTextError";
  }
}

const swapped = (bytes: Buffer): Buffer => Buffer.from(bytes).swap16();

/** The characters of the bytes in the first encoding that gives them back. */
function decode(bytes: Buffer): { characters: string; encoding: FileEncoding } {
  // UTF-16 needs its byte order mark: without one, the bytes do not say it.
  if (bytes.length >= 2 && bytes.length % 2 === 0) {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) {
      return { characters: bytes.toString("utf16le"), encoding: "utf-16le" };
    }
    if (bytes[0] === 0xfe && bytes[1] === 0xff) {
      return { characters: swapped(bytes).toString("utf16le"), encoding: "utf-16be" };
    }
  }
  if (isUtf8(bytes)) {
    return { characters: bytes.toString("utf8"), encoding: "utf-8" };
  }
  // Each byte is a character here, so these two give any bytes back.
  const characters = bytes.toString("latin1");
  const inWindows = characters.replace(
    /[\x80-\x9F]/g,
    (control) => WINDOWS_1252[control.charCodeAt(0) - 0x80],
  );
  return inWindows === characters
    ? { characters, encoding: "iso-8859-1" }
    : { characters: inWindows, encoding: "windows-1252" };
}

/** The text of a file with these bytes, and the format of the file. */
export function decodeFile(bytes: Buffer): { text: string; format: FileFormat } {
  const { characters, encoding } = decode(bytes);
  const bom = characters.startsWith(BYTE_ORDER_MARK);
  const marked = bom ? characters.slice(BYTE_ORDER_MARK.length) : characters;
  return {
    // Mixed line ends are split too. A save then writes the line end that
    // `extractLinefeed` chose.
    text: marked.includes("\r") ? marked.split(/\r\n|\n\r|\n|\r/g).join("\n") : marked,
    format: { encoding, bom, linefeed: extractLinefeed(marked) },
  };
}

/** The bytes of a text in an encoding that has one byte for each character. */
function encodeSingleBytes(text: string, encoding: "iso-8859-1" | "windows-1252"): Buffer {
  const bytes = Buffer.alloc(text.length);
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    const special = encoding === "windows-1252" ? WINDOWS_1252.indexOf(text[i]) : -1;
    if (special >= 0) {
      bytes[i] = 0x80 + special;
    } else if (code < 0x80 || (code >= 0xa0 && code <= 0xff)) {
      bytes[i] = code;
    } else if (encoding === "iso-8859-1" && code < 0xa0) {
      bytes[i] = code;
    } else {
      throw new UnencodableTextError(
        String.fromCodePoint(text.codePointAt(i) ?? code),
        text.slice(0, i).split("\n").length,
        encoding,
      );
    }
  }
  return bytes;
}

/**
 * The bytes of a file of this format that holds `text`.
 *
 * @throws UnencodableTextError when the encoding lacks a character of the text
 */
export function encodeFile(text: string, format: FileFormat): Buffer {
  const { encoding, bom, linefeed } = format;
  if (encoding === "iso-8859-1" || encoding === "windows-1252") {
    // The line of a character in the error is a line of the text.
    const encoded = encodeSingleBytes(text, encoding);
    return linefeed === "\n"
      ? encoded
      : Buffer.from(encoded.toString("latin1").split("\n").join(linefeed), "latin1");
  }
  const characters =
    (bom ? BYTE_ORDER_MARK : "") + (linefeed === "\n" ? text : text.split("\n").join(linefeed));
  switch (encoding) {
    case "utf-8":
      return Buffer.from(characters, "utf8");
    case "utf-16le":
      return Buffer.from(characters, "utf16le");
    case "utf-16be":
      return swapped(Buffer.from(characters, "utf16le"));
  }
}
