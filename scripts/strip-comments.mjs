import { readFileSync, writeFileSync } from "node:fs";
import ts from "typescript";

const file = process.argv[2];
const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
writeFileSync(file, ts.createPrinter({ removeComments: true }).printFile(source));
