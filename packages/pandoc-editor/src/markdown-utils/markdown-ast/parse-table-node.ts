/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        parseTableNode
 * CVM-Role:        Utility
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     Since table node parsing is very complex as the
 *                  corresponding lezer parser is intentionally "dumb" (likely
 *                  to increase parser speed), parsing tables requires a lot of
 *                  code which is why this function has been externalized.
 *
 *                  TODO: Fix the table parsing. The Markdown parser does
 *                  successfully detect most tables, but it's really bad at
 *                  properly marking delimiters, headers, and cells.
 *
 * END HEADER
 */

import type { SyntaxNode } from "@lezer/common";
import { genericTextNode } from "./generic-text-node";
import type { Table, TableCell, TableRow, TextNode } from "./index";
import type { MarkdownSource } from "./markdown-source";
import { parseChildren } from "./parse-children";

const ALIGNMENTS: Readonly<Record<string, Table["alignment"][number]>> = {
  GridTableColumnDefault: null,
  GridTableColumnLeft: "left",
  GridTableColumnCenter: "center",
  GridTableColumnRight: "right",
};

function childrenOf(node: SyntaxNode): SyntaxNode[] {
  const children: SyntaxNode[] = [];
  for (let child = node.firstChild; child !== null; child = child.nextSibling) {
    children.push(child);
  }
  return children;
}

/**
 * Parses a simple or multiline table ("TextTable"). The runs of dashes of one
 * of its lines show where the columns are, and the cells of a row have one
 * node for each line of the row.
 */
function parseTextTable(node: SyntaxNode, markdown: MarkdownSource): Table {
  const dashes = node.getChildren("TableDelimiter").find(({ firstChild }) => firstChild !== null)!;
  const columns = childrenOf(dashes);
  const starts = columns.map(({ from }) => from - dashes.from);
  const rows = childrenOf(node).filter(({ name }) => name !== "TableDelimiter");
  return {
    type: "Table",
    name: node.name,
    tableType: "text",
    from: node.from,
    to: node.to,
    whitespaceBefore: "",
    alignment: columns.map(({ name }) => ALIGNMENTS[name]),
    attributes: {},
    rows: rows.map((row): TableRow => {
      const isHeader = row.name === "TableHeader";
      const pieces = row.getChildren("TableRowLine").flatMap((line) =>
        line.getChildren("TableCell").map((cell) => ({
          cell,
          column: starts.findLastIndex((at) => cell.from - line.from >= at),
        })),
      );
      return {
        type: "TableRow",
        name: row.name,
        from: row.from,
        to: row.to,
        isHeaderOrFooter: isHeader,
        whitespaceBefore: "",
        attributes: {},
        cells: starts.map((_start, index): TableCell => {
          const lines = pieces.filter(({ column }) => column === index).map(({ cell }) => cell);
          const range = { from: lines[0]?.from ?? row.to, to: lines.at(-1)?.to ?? row.to };
          const cell: TableCell = {
            type: "TableCell",
            name: isHeader ? "th" : "td",
            ...range,
            padding: range,
            whitespaceBefore: "",
            children: [],
            textContent: lines.map(({ from, to }) => markdown.substring(from, to)).join("\n"),
            attributes: {},
          };
          for (const line of lines) {
            if (cell.children.length > 0) {
              cell.children.push(genericTextNode(line.from, line.from, "", "\n"));
            }
            const content: TableCell = { ...cell, from: line.from, to: line.to, children: [] };
            parseChildren(content, line, markdown);
            cell.children.push(...content.children);
          }
          return cell;
        }),
      };
    }),
  };
}

/**
 * Parses a SyntaxNode of name "Table" or "TextTable". NOTE the following caveats:
 *
 * * The parser can be a bit sloppy, and the AST parser attempts to always
 *   construct a valid table. If that isn't possible, a generic text node will
 *   be returned.
 * * Some rows in the table node may have incorrect numbers of cells. We leave
 *   this to the caller to deal with (i.e., impute missing cells or "throw away"
 *   superfluous ones, or even add new cells to all other rows).
 *
 * @param   {SyntaxNode}      node      The node to parse
 * @param   {MarkdownSource}  markdown  The original Markdown source
 *
 * @return  {Table|TextNode}            The parsed Table AST node. If the parser
 *                                      could not parse the table, a TextNode is
 *                                      returned instead.
 */
export function parseTableNode(node: SyntaxNode, markdown: MarkdownSource): Table | TextNode {
  if (node.name === "TextTable") {
    return parseTextTable(node, markdown);
  }

  // A few NOTEs on how the Lezer parser handles Markdown tables.
  // 1. It only supports GFM tables, i.e., pipe tables. Marijn has implemented
  //    this spec: https://github.github.com/gfm/#tables-extension-
  // 2. The header row has node name "TableHeader"
  // 3. The delimiting row (required) is a "TableDelimiter" and sibling of
  //    "TableHeader" and "TableRows"
  // 4. All "TableDelimiter" that are not the delimiting row are children of
  //    "TableHeader" or "TableRows"
  // 5. Empty cells are not mounted using a "TableCell"
  // 6. Tables where one row has too many columns are not mounted as Table nodes
  // 7. Tables containing ambiguous rows may be mounted with no TableHeader, and
  //    the delimiting row is a child of a TableRow
  // 8. Rows with too few columns will still be detected, but then have too few
  //    TableCell/TableDelimiter nodes
  // 9. Our parser ALSO supports Grid tables. These can have logical rows that
  //    consist of multiple lines. The AST-parser needs to allow those, too.

  // ===========================================================================

  // To properly convert a "Table" SyntaxNode into a Table ASTNode, we need to
  // proceed methodically.

  // 1. We determine the correct number of columns by looking at the
  //    TableDelimiter node that is a direct child of the Table node. If there
  //    is none, we return a generic Text Node (an error w/o losing information)
  const delimitingRow = node.getChild("TableDelimiter");
  if (delimitingRow === null) {
    // TODO: Right now, this line will trigger for grid tables (I literally
    // forgot that I implemented a parser for that).
    console.warn(
      "Could not parse Table: Could not find a delimiting row. This can be caused by ambiguous table markup.",
    );
    return genericTextNode(node.from, node.to, markdown.substring(node.from, node.to));
  }

  const astNode: Table = {
    type: "Table",
    name: "Table",
    // Pipe tables must start with the header row while grid tables start with a
    // delimiter -> here we can distinguish them.
    tableType: node.firstChild?.name === "TableDelimiter" ? "grid" : "pipe",
    from: node.from,
    to: node.to,
    whitespaceBefore: "",
    alignment: [],
    rows: [],
    attributes: {},
  };

  // TODO: Create two sub-functions; one which does the same as below to parse
  // pipe tables, and one that parses grid tables.

  // 2. We detect both the number of columns as well as the alignment using the
  //    delimiter row. Grid-table border plus signs are column boundaries; pipe
  //    tables use Pandoc's :--- / ---: / :---: alignment markers.
  const delimiterSource = markdown.substring(delimitingRow.from, delimitingRow.to);
  if (astNode.tableType === "grid") {
    let column = delimitingRow.firstChild;
    while (column !== null) {
      if (Object.hasOwn(ALIGNMENTS, column.name)) {
        astNode.alignment.push(ALIGNMENTS[column.name]);
      }
      column = column.nextSibling;
    }
  } else {
    astNode.alignment = delimiterSource
      // Account for Emacs tables, whose delimiter separators may be "+".
      .replaceAll("+", "|")
      .split("|")
      .map((c) => c.trim())
      // NOTE: |-|-| will result in ['', '-', '-', ''] -> filter out
      .filter((c) => c.length > 0)
      .map((c) => {
        if (c.startsWith(":") && c.endsWith(":")) {
          return "center";
        } else if (c.startsWith(":")) {
          return "left";
        } else if (c.endsWith(":")) {
          return "right";
        } else {
          return null;
        }
      });
  }

  // Delimiter row determines alignment + correct number of columns
  const nCols = astNode.alignment.length;

  if (astNode.tableType === "grid") {
    // The vendored parser has already run gridtables' tracing algorithm. A
    // TableCell may therefore span multiple physical source lines, represented
    // as TableCellLine children. Parse only those content slices and ignore the
    // rectangular source gaps containing neighboring borders. This mirrors
    // Pandoc's `GT.mapCells` + `removeOneLeadingSpace` conversion instead of
    // reinterpreting the grid geometry here.
    let gridRow = node.firstChild;
    while (gridRow !== null) {
      if (gridRow.name !== "TableHeader" && gridRow.name !== "TableRow") {
        gridRow = gridRow.nextSibling;
        continue;
      }
      const tableRow: TableRow = {
        type: "TableRow",
        name: gridRow.name,
        from: gridRow.from,
        to: gridRow.to,
        cells: [],
        isHeaderOrFooter: gridRow.name === "TableHeader",
        whitespaceBefore: "",
        attributes: {},
      };

      for (const cell of gridRow.getChildren("TableCell")) {
        const cellNode: TableCell = {
          type: "TableCell",
          name: tableRow.isHeaderOrFooter ? "th" : "td",
          from: cell.from,
          to: cell.to,
          whitespaceBefore: "",
          children: [],
          padding: { from: cell.from, to: cell.to },
          textContent: "",
          attributes: {},
        };
        const textLines: string[] = [];
        const physicalLines = cell.getChildren("TableCellLine");
        for (let lineIndex = 0; lineIndex < physicalLines.length; lineIndex++) {
          const physicalLine = physicalLines[lineIndex];
          const lineNode: TableCell = {
            ...cellNode,
            from: physicalLine.from,
            to: physicalLine.to,
            children: [],
            padding: { from: physicalLine.from, to: physicalLine.to },
            textContent: markdown.substring(physicalLine.from, physicalLine.to),
          };
          parseChildren(lineNode, physicalLine, markdown);
          cellNode.children.push(...lineNode.children);
          textLines.push(lineNode.textContent);
          if (lineIndex + 1 < physicalLines.length) {
            // Pandoc rejoins physical grid-cell lines with newlines before
            // parsing blocks. In ordinary cell prose this becomes SoftBreak;
            // preserve an equivalent separator in the editor AST without
            // treating intervening grid borders as authored cell text.
            cellNode.children.push(genericTextNode(physicalLine.to, physicalLine.to, "", "\n"));
          }
        }
        cellNode.textContent = textLines.join("\n");
        tableRow.cells.push(cellNode);
      }

      // Free grid slots become empty cells in gridtables' `toMutableArray`.
      // The editor AST does not yet model row/col spans, so padding is only
      // appropriate for simple rows rather than rows containing a spanning
      // cell. The common simple case is identified by a short cell count.
      while (tableRow.cells.length < nCols) {
        const at = gridRow.to;
        tableRow.cells.push({
          type: "TableCell",
          name: tableRow.isHeaderOrFooter ? "th" : "td",
          from: at,
          to: at,
          whitespaceBefore: "",
          children: [],
          padding: { from: at, to: at },
          textContent: "",
          attributes: {},
        });
      }
      astNode.rows.push(tableRow);
      gridRow = gridRow.nextSibling;
    }
    return astNode;
  }

  // 2. Iterate over all top-level children, which can be TableHeader or
  //    TableRow to extract all rows.
  let row = node.firstChild;
  while (row !== null) {
    if (row.name === "TableDelimiter") {
      row = row.nextSibling;
      continue; // Skip the delimiting row
    }

    const tableRow: TableRow = {
      type: "TableRow",
      name: row.name,
      from: row.from,
      to: row.to,
      cells: [],
      isHeaderOrFooter: row.name === "TableHeader",
      whitespaceBefore: "",
      attributes: {},
    };

    astNode.rows.push(tableRow);

    // Each row consists of a mixture of TableCell and TableDelimiter. Note that
    // empty cells are not mounted as TableCell. Also, tables are still valid if
    // the leading and trailing pipes are left off. Finally, those leading and
    // trailing pipes can be left off randomly. We have to make a decision here,
    // which is the following: If a row starts with a delim and delim.from ===
    // row.from, we assume that this row starts with a delim. If delim.from >
    // row.from, we assume that this row starts with a whitespace-only cell that
    // hasn't been mounted by the parser.
    let child = row.firstChild;
    if (child === null) {
      console.warn("Could not parse Table: A row node had zero children.");
      return genericTextNode(node.from, node.to, markdown.substring(node.from, node.to));
    }

    let hasHiddenFirstCell = false;
    if (child.name === "TableDelimiter" && child.from > row.from) {
      // We assume the row starts with a non-mounted, whitespace-only cell
      hasHiddenFirstCell = true;
      // Put the cell on the whitespace in the middle, before which a caret stands
      const from = row.from + Math.floor((child.from - row.from) / 2);
      const to = from;

      tableRow.cells.push({
        type: "TableCell",
        name: "TableCell",
        from,
        to,
        whitespaceBefore: "",
        children: [],
        padding: {
          // Retain the cell's padding (the entire cell content from delimiter to delimiter)
          from: row.from,
          to: child.from,
        },
        textContent: "",
        attributes: {},
      });
    }

    // At this point, we have accounted for a "hidden" first cell. Now we can
    // implement a simpler logic.
    let wasDelim = false;
    while (child !== null) {
      if (child.name === "TableDelimiter" && !wasDelim) {
        wasDelim = true;
      } else if (child.name === "TableDelimiter" && wasDelim) {
        // Last iteration was a TableDelimiter, and now again --> Unmounted cell
        const prev = child.prevSibling!;
        // Put the cell on the whitespace in the middle, before which a caret stands
        const from = prev.to + Math.floor((child.from - prev.to) / 2);
        const to = from;

        const cellNode: TableCell = {
          type: "TableCell",
          name: tableRow.isHeaderOrFooter ? "th" : "td",
          from,
          to,
          whitespaceBefore: "",
          children: [],
          padding: {
            // Retain the cell's padding (the entire cell content from delimiter to delimiter)
            from: prev.to,
            to: child.from,
          },
          textContent: "",
          attributes: {},
        };
        tableRow.cells.push(cellNode);
      } else if (child.name === "TableCell") {
        // Functional table cell. NOTE: The Lezer parser will trim whitespace
        // from the start and end.
        const cellNode: TableCell = {
          type: "TableCell",
          name: tableRow.isHeaderOrFooter ? "th" : "td",
          from: child.from,
          to: child.to,
          whitespaceBefore: "",
          children: [],
          padding: {
            // Retain the cell's padding (the entire cell content from delimiter to delimiter)
            from: child.prevSibling !== null ? child.prevSibling.to : row.from,
            to: child.nextSibling !== null ? child.nextSibling.from : row.to,
          },
          textContent: markdown.substring(child.from, child.to),
          attributes: {},
        };
        parseChildren(cellNode, child, markdown);
        tableRow.cells.push(cellNode);
        wasDelim = false;
      } else {
        console.warn(`Could not fully parse Table node: Unexpected node "${child.name}" in row.`);
        wasDelim = false;
      }
      child = child.nextSibling;
    }

    // There is one final thing to do before we are done with the table row. We
    // have to check our assumption of "hidden" first cells. If a row has one
    // too many cells, we need to remove the first one again, because our
    // assumption was clearly wrong in this case.
    if (hasHiddenFirstCell && tableRow.cells.length === nCols + 1) {
      tableRow.cells.shift();
    }

    // Pandoc's `pipeTable` normalizes every authored row to the number of
    // columns declared by the delimiter line: extra cells are discarded and
    // missing cells become empty cells. Keep the editor AST on that same
    // semantic shape while the Lezer tree itself still preserves every
    // authored delimiter/cell span for editing.
    if (astNode.tableType === "pipe") {
      tableRow.cells = tableRow.cells.slice(0, nCols);
      while (tableRow.cells.length < nCols) {
        const at = row.to;
        tableRow.cells.push({
          type: "TableCell",
          name: tableRow.isHeaderOrFooter ? "th" : "td",
          from: at,
          to: at,
          whitespaceBefore: "",
          children: [],
          padding: { from: at, to: at },
          textContent: "",
          attributes: {},
        });
      }
    }

    // Next row
    row = row.nextSibling;
  }

  return astNode;
}
