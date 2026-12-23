import { rawTikzInput } from "@common/util/tikz-source-blocks";
import path from "path";

export function tikzInputFile(source: string, docPath: string): string | undefined {
  const input = rawTikzInput(source);
  return input === null || docPath === "" ? undefined : path.resolve(path.dirname(docPath), input);
}
