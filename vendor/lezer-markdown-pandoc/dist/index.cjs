'use strict';

var common = require('@lezer/common');
var highlight = require('@lezer/highlight');
var entities = require('entities');

/**
 * Lookahead over the block input.
 *
 * A Lezer BlockParser cannot roll BlockContext back after `nextLine()`, so a
 * Pandoc rule that needs lookahead reads the input ahead of the context. As
 * `InputStream.peek` of @lezer/lr, a rule asks for one position after the
 * other, the input is read when a position is asked for, and the context
 * keeps how far the rule looked: a node whose parse looked past its end has
 * that distance in `NodeProp.lookAhead`, and an incremental parse uses the
 * node again only when the text that it looked at did not change.
 *
 * This interface has no read to the end of the input and no length of the
 * input. A rule whose end can be anywhere in the rest of the document (an
 * environment or a group that is not closed yet) uses `find`. As the tree of
 * bracket pairs in VS Code (`bracketPairsTree`), `find` does not read the
 * unchanged text again after each edit: what a piece of the document does to
 * the search is kept with the piece, and a piece is read only when it is new or
 * when the end is in it.
 */
const FIRST_WINDOW = 2048;
/** What a search needs to know of a piece, read one time for each piece. */
class PieceNotes {
    constructor(read) {
        this.read = read;
        this.kept = new WeakMap();
    }
    of(key, text) {
        let note = this.kept.get(key);
        if (note === undefined) {
            note = this.read(text());
            this.kept.set(key, note);
        }
        return note;
    }
}
/** A complete string as the source of a syntax rule. */
function stringSource(text) {
    return {
        charAt: offset => text.charAt(offset),
        lineFrom: offset => {
            const newline = text.indexOf("\n", offset);
            return text.slice(offset, newline < 0 ? text.length : newline);
        },
        find: (offset, search) => {
            const result = search.scan(text, offset, 0);
            return "end" in result ? result.end : null;
        },
    };
}
/** The input from the document offset `start` on. Offsets are relative to it. */
class Lookahead {
    constructor(input, start, 
    /** Called with the document offset after the last position a rule asked for. */
    looked) {
        this.input = input;
        this.start = start;
        this.looked = looked;
        this.text = "";
        this.window = FIRST_WINDOW;
    }
    /** Read the next window. False when the input has no more text. */
    readMore() {
        const from = this.start + this.text.length;
        if (from >= this.input.length)
            return false;
        this.text += this.input.read(from, Math.min(this.input.length, from + this.window));
        this.window *= 2;
        return true;
    }
    charAt(offset) {
        this.looked(this.start + offset + 1);
        while (offset >= this.text.length) {
            if (!this.readMore())
                return "";
        }
        return this.text.charAt(offset);
    }
    lineFrom(offset) {
        const newline = this.lineFeedFrom(offset);
        return this.text.slice(offset, newline < 0 ? this.text.length : newline);
    }
    find(offset, search) {
        let depth = 0;
        let first = true;
        for (const piece of inputPieces(this.input, this.start + offset)) {
            if (!first) {
                const text = () => this.input.read(piece.from, piece.to);
                const after = search.pass(piece.key, text, depth);
                if (after !== null) {
                    depth = after;
                    continue;
                }
            }
            const from = first ? this.start : piece.from;
            const text = this.input.read(from, piece.to);
            const result = search.scan(text, first ? offset : 0, depth);
            if ("end" in result) {
                // The rule knows the line of the end.
                const newline = text.indexOf("\n", result.end);
                this.looked(newline < 0 ? piece.to + 1 : from + newline + 1);
                return from + result.end - this.start;
            }
            depth = result.depth;
            first = false;
        }
        this.looked(this.input.length + 1);
        return null;
    }
    /** The source between two offsets that a rule has read already. */
    slice(from, to) {
        return this.text.slice(from, to);
    }
    /**
     * The physical lines that start at or after `offset`. Text that ends with a
     * line feed has an empty last line, as with `split("\n")`.
     */
    *lines(offset = 0) {
        for (let from = offset;;) {
            const newline = this.lineFeedFrom(from);
            const last = newline < 0;
            yield {
                from: this.start + from,
                text: this.text.slice(from, last ? this.text.length : newline),
                last,
            };
            if (last)
                return;
            from = newline + 1;
        }
    }
    lineFeedFrom(offset) {
        let newline = this.text.indexOf("\n", offset);
        while (newline < 0) {
            const searched = Math.max(offset, this.text.length);
            if (!this.readMore()) {
                this.looked(this.start + this.text.length + 1);
                return -1;
            }
            newline = this.text.indexOf("\n", searched);
        }
        this.looked(this.start + newline + 1);
        return newline;
    }
}
function inputPieces(input, from) {
    return "pieces" in input ? input.pieces(from) : windows(input, from);
}
/**
 * The pieces of an input that knows no pieces: windows of whole lines, each
 * twice as long as the one before it. None of them is the same in another
 * version of the document.
 */
function* windows(input, start) {
    let from = start;
    let size = FIRST_WINDOW;
    do {
        let to = Math.min(input.length, from + size);
        while (to < input.length) {
            const chunk = input.chunk(to);
            const newline = chunk.indexOf("\n");
            to += newline < 0 ? Math.max(1, chunk.length) : newline + 1;
            if (newline >= 0)
                break;
        }
        yield { from, to, key: {} };
        from = to;
        size *= 2;
    } while (from < input.length);
}

class CompositeBlock {
    static create(type, value, from, parentHash, end) {
        let hash = addHash(parentHash, type, value);
        return new CompositeBlock(type, value, from, hash, addHash(hash, 0, 1), false, end, [], []);
    }
    /**
    A block in another one. The lines in an `open` block have no markup of
    it, so the blocks in it are read as those around it. Only a block that
    is `bound` to its place depends on whether an open block is around it.
    @internal
    */
    static createIn(parent, type, value, from, end, open) {
        // Inside an open block in an open block is inside an open block
        let bound = !open ? addHash(parent.boundHash, type, value) : parent.open ? parent.boundHash : addHash(parent.boundHash, type, 0);
        return new CompositeBlock(type, value, from, open ? parent.hash : addHash(parent.hash, type, value), bound, open, end, [], []);
    }
    constructor(type, 
    // Used for indentation in list items, markup character in lists
    value, from, 
    /**
    The `NodeProp.contextHash` of the blocks in this one: which
    markup the lines have before the text of the block. @internal
    */
    hash, 
    /**
    The `NodeProp.contextHash` of the bound blocks in this one,
    which also holds whether there is an open block. @internal
    */
    boundHash, 
    /**
    @internal
    */
    open, end, children, positions) {
        this.type = type;
        this.value = value;
        this.from = from;
        this.hash = hash;
        this.boundHash = boundHash;
        this.open = open;
        this.end = end;
        this.children = children;
        this.positions = positions;
        /**
        Whether the parse of this block, or of a block in it, depends on the
        open blocks around it. @internal
        */
        this.bound = false;
        /**
        Pandoc list items and notes have two continuation phases. Before a blank
        line, unindented physical lines may remain in the current raw block. After
        a blank line, `listContinuation` and `noteBlock` require the continuation
        indent before lazy continuation can resume. @internal
        */
        this.pandocNeedsIndent = false;
        /**
        The position up to which the parse of this block and its children
        looked. @internal
        */
        this.lookedTo = 0;
    }
    /**
    Whether a node of an earlier tree was read as it would be read here.
    @internal
    */
    takes(node) {
        let hash = node.prop(common.NodeProp.contextHash);
        return hash == this.hash || hash == this.boundHash;
    }
    /**
    Add a child node. `lookedTo` is the position up to which its parse
    looked. A reused node has its own `NodeProp.lookAhead` already.
    */
    addChild(child, pos, lookedTo = 0, bound = false) {
        let end = this.from + pos + child.length;
        let lookAhead = Math.max(lookedTo - end, child.prop(common.NodeProp.lookAhead) || 0);
        let hash = bound ? this.boundHash : this.hash;
        if (child.prop(common.NodeProp.contextHash) != hash || lookAhead != (child.prop(common.NodeProp.lookAhead) || 0))
            child = new common.Tree(child.type, child.children, child.positions, child.length, blockProps(hash, lookAhead));
        this.lookedTo = Math.max(this.lookedTo, end + lookAhead);
        // Whatever is around an open block, the blocks in it are in an open block
        if (bound && !this.open)
            this.bound = true;
        this.children.push(child);
        this.positions.push(pos);
    }
    toTree(nodeSet, end = this.end) {
        let last = this.children.length - 1;
        if (last >= 0)
            end = Math.max(end, this.positions[last] + this.children[last].length + this.from);
        return new common.Tree(nodeSet.types[this.type], this.children, this.positions, end - this.from).balance({
            makeTree: (children, positions, length) => {
                // A group looked as far as the farthest of its blocks, and is bound
                // when one of them is, so that it can be reused without looking into it
                let lookAhead = 0, hash = this.hash;
                for (let i = 0; i < children.length; i++) {
                    let child = children[i], childLookAhead = child instanceof common.Tree && child.prop(common.NodeProp.lookAhead);
                    if (childLookAhead)
                        lookAhead = Math.max(lookAhead, positions[i] + child.length + childLookAhead - length);
                    if (child instanceof common.Tree && child.prop(common.NodeProp.contextHash) == this.boundHash)
                        hash = this.boundHash;
                }
                return new common.Tree(common.NodeType.none, children, positions, length, blockProps(hash, lookAhead));
            }
        });
    }
}
function addHash(hash, type, value) {
    return (hash + (hash << 8) + type + (value << 4)) | 0;
}
function blockProps(contextHash, lookAhead) {
    let props = [[common.NodeProp.contextHash, contextHash]];
    if (lookAhead)
        props.push([common.NodeProp.lookAhead, lookAhead]);
    return props;
}
var Type;
(function (Type) {
    Type[Type["Document"] = 1] = "Document";
    Type[Type["CodeBlock"] = 2] = "CodeBlock";
    Type[Type["FencedCode"] = 3] = "FencedCode";
    Type[Type["Blockquote"] = 4] = "Blockquote";
    Type[Type["HorizontalRule"] = 5] = "HorizontalRule";
    Type[Type["BulletList"] = 6] = "BulletList";
    Type[Type["OrderedList"] = 7] = "OrderedList";
    Type[Type["ListItem"] = 8] = "ListItem";
    Type[Type["ATXHeading"] = 9] = "ATXHeading";
    Type[Type["SetextHeading1"] = 10] = "SetextHeading1";
    Type[Type["SetextHeading2"] = 11] = "SetextHeading2";
    Type[Type["HTMLBlock"] = 12] = "HTMLBlock";
    Type[Type["LinkReference"] = 13] = "LinkReference";
    Type[Type["Paragraph"] = 14] = "Paragraph";
    Type[Type["CommentBlock"] = 15] = "CommentBlock";
    Type[Type["ProcessingInstructionBlock"] = 16] = "ProcessingInstructionBlock";
    // Inline
    Type[Type["Escape"] = 17] = "Escape";
    Type[Type["Entity"] = 18] = "Entity";
    Type[Type["HardBreak"] = 19] = "HardBreak";
    Type[Type["Emphasis"] = 20] = "Emphasis";
    Type[Type["StrongEmphasis"] = 21] = "StrongEmphasis";
    Type[Type["Link"] = 22] = "Link";
    Type[Type["Image"] = 23] = "Image";
    Type[Type["InlineCode"] = 24] = "InlineCode";
    Type[Type["HTMLTag"] = 25] = "HTMLTag";
    Type[Type["Comment"] = 26] = "Comment";
    Type[Type["ProcessingInstruction"] = 27] = "ProcessingInstruction";
    Type[Type["Autolink"] = 28] = "Autolink";
    // Smaller tokens
    Type[Type["HeaderMark"] = 29] = "HeaderMark";
    Type[Type["QuoteMark"] = 30] = "QuoteMark";
    Type[Type["ListMark"] = 31] = "ListMark";
    Type[Type["LinkMark"] = 32] = "LinkMark";
    Type[Type["EmphasisMark"] = 33] = "EmphasisMark";
    Type[Type["CodeMark"] = 34] = "CodeMark";
    Type[Type["CodeText"] = 35] = "CodeText";
    Type[Type["CodeInfo"] = 36] = "CodeInfo";
    Type[Type["LinkTitle"] = 37] = "LinkTitle";
    Type[Type["LinkLabel"] = 38] = "LinkLabel";
    Type[Type["URL"] = 39] = "URL";
})(Type || (Type = {}));
/**
Data structure used to accumulate a block's content during [leaf
block parsing](#BlockParser.leaf).
*/
class LeafBlock {
    /**
    @internal
    */
    constructor(
    /**
    The start position of the block.
    */
    start, 
    /**
    The block's text content.
    */
    content) {
        this.start = start;
        this.content = content;
        /**
        @internal
        */
        this.marks = [];
        /**
        The block parsers active for this block.
        */
        this.parsers = [];
    }
}
/**
Data structure used during block-level per-line parsing.
*/
class Line {
    constructor() {
        /**
        The line's full text.
        */
        this.text = "";
        /**
        The base indent provided by the composite contexts (that have
        been handled so far).
        */
        this.baseIndent = 0;
        /**
        The string position corresponding to the base indent.
        */
        this.basePos = 0;
        /**
        The number of contexts handled @internal
        */
        this.depth = 0;
        /**
        Any markers (i.e. block quote markers) parsed for the contexts.
        A block parser that moves across lines, covering such marks, may
        need to include these in its node structure.
        */
        this.markers = [];
        /**
        The position of the next non-whitespace character beyond any
        list, blockquote, or other composite block markers.
        */
        this.pos = 0;
        /**
        The column of the next non-whitespace character.
        */
        this.indent = 0;
        /**
        The character code of the character after `pos`.
        */
        this.next = -1;
        /**
        This physical line lacks a `>` marker but is being retained inside a
        Pandoc-style block quote as lazy continuation text. @internal
        */
        this.lazyBlockquoteContinuation = false;
    }
    /**
    @internal
    */
    forward() {
        if (this.basePos > this.pos)
            this.forwardInner();
    }
    /**
    @internal
    */
    forwardInner() {
        let newPos = this.skipSpace(this.basePos);
        this.indent = this.countIndent(newPos, this.pos, this.indent);
        this.pos = newPos;
        this.next = newPos == this.text.length ? -1 : this.text.charCodeAt(newPos);
    }
    /**
    Skip whitespace after the given position, return the position of
    the next non-space character or the end of the line if there's
    only space after `from`.
    */
    skipSpace(from) { return skipSpace(this.text, from); }
    /**
    @internal
    */
    reset(text) {
        this.text = text;
        this.lazyBlockquoteContinuation = false;
        this.baseIndent = this.basePos = this.pos = this.indent = 0;
        this.forwardInner();
        this.depth = 1;
        while (this.markers.length)
            this.markers.pop();
    }
    /**
    Move the line's base position forward to the given position.
    This should only be called by composite [block
    parsers](#BlockParser.parse) or [markup skipping
    functions](#NodeSpec.composite).
    */
    moveBase(to) {
        this.basePos = to;
        this.baseIndent = this.countIndent(to, this.pos, this.indent);
    }
    /**
    Move the line's base position forward to the given _column_.
    */
    moveBaseColumn(indent) {
        this.baseIndent = indent;
        this.basePos = this.findColumn(indent);
    }
    /**
    Store a composite-block-level marker. Should be called from
    [markup skipping functions](#NodeSpec.composite) when they
    consume any non-whitespace characters.
    */
    addMarker(elt) {
        this.markers.push(elt);
    }
    /**
    Find the column position at `to`, optionally starting at a given
    position and column.
    */
    countIndent(to, from = 0, indent = 0) {
        for (let i = from; i < to; i++)
            indent += this.text.charCodeAt(i) == 9 ? 4 - indent % 4 : 1;
        return indent;
    }
    /**
    Find the position corresponding to the given column.
    */
    findColumn(goal) {
        let i = 0;
        for (let indent = 0; i < this.text.length && indent < goal; i++)
            indent += this.text.charCodeAt(i) == 9 ? 4 - indent % 4 : 1;
        return i;
    }
    /**
    @internal
    */
    scrub() {
        if (!this.baseIndent)
            return this.text;
        let result = "";
        for (let i = 0; i < this.basePos; i++)
            result += " ";
        return result + this.text.slice(this.basePos);
    }
}
function skipForList(bl, cx, line) {
    if (line.pos == line.text.length ||
        (bl != cx.block && line.indent >= cx.stack[line.depth + 1].value + line.baseIndent))
        return true;
    if (line.indent >= line.baseIndent + 4)
        return false;
    let size = (bl.type == Type.OrderedList ? isOrderedList : isBulletList)(line, cx, false);
    let anyListStart = isBulletList(line, cx, false) >= 0 || isOrderedList(line, cx, false) >= 0;
    let activeItem;
    for (let i = cx.stack.length - 1; i >= 0; i--) {
        if (cx.stack[i].type == Type.ListItem) {
            activeItem = cx.stack[i];
            break;
        }
    }
    let continuationIndented = activeItem != null &&
        line.indent >= line.baseIndent + activeItem.value;
    if (cx.parser.pandocParagraphContinuation && size < 0 && !anyListStart &&
        isFencedCode(line) < 0 && activeItem != null &&
        (!activeItem.pandocNeedsIndent || continuationIndented)) {
        // Pandoc `rawListItem` / `listLine` allows an unindented non-list line to
        // remain inside the current list item. This is how a following raw-TeX
        // block, paragraph continuation, block quote text, etc. stays owned by the
        // list item. A new list marker or fenced code opener terminates this lazy
        // continuation. Reference: Markdown.hs `rawListItem`, `listLine`.
        return true;
    }
    return size > 0 &&
        (bl.type != Type.BulletList || isHorizontalRule(line, cx, false) < 0) &&
        line.text.charCodeAt(line.pos + size - 1) == bl.value;
}
const DefaultSkipMarkup = {
    [Type.Blockquote](bl, cx, line) {
        if (line.next != 62 /* '>' */) {
            // Pandoc `emailLine` carries unmarked physical lines into the current
            // block quote through the Markdown `endline` parser. That parser refuses
            // to cross a fenced-code opener when Ext_backtick_code_blocks is enabled,
            // so an unmarked ```/~~~ line closes the quote rather than becoming a
            // fenced code block inside it. Reference: Markdown.hs `emailLine` and
            // `endline` (the `codeBlockFenced` negative lookahead).
            if (cx.parser.lazyBlockquotes && line.next > -1 && isFencedCode(line) < 0) {
                line.lazyBlockquoteContinuation = true;
                return true;
            }
            return false;
        }
        line.markers.push(elt(Type.QuoteMark, cx.lineStart + line.pos, cx.lineStart + line.pos + 1));
        line.moveBase(line.pos + (space(line.text.charCodeAt(line.pos + 1)) ? 2 : 1));
        bl.end = cx.lineStart + line.text.length;
        return true;
    },
    [Type.ListItem](bl, _cx, line) {
        if (line.next < 0) {
            if (_cx.parser.pandocParagraphContinuation)
                bl.pandocNeedsIndent = true;
            line.moveBaseColumn(line.baseIndent + bl.value);
            return true;
        }
        if (line.indent < line.baseIndent + bl.value && line.next > -1) {
            if (_cx.parser.pandocParagraphContinuation &&
                !bl.pandocNeedsIndent &&
                isBulletList(line, _cx, false) < 0 &&
                isOrderedList(line, _cx, false) < 0 &&
                isFencedCode(line) < 0) {
                return true;
            }
            return false;
        }
        if (_cx.parser.pandocParagraphContinuation)
            bl.pandocNeedsIndent = false;
        line.moveBaseColumn(line.baseIndent + bl.value);
        return true;
    },
    [Type.OrderedList]: skipForList,
    [Type.BulletList]: skipForList,
    [Type.Document]() { return true; }
};
function space(ch) { return ch == 32 || ch == 9 || ch == 10 || ch == 13; }
function skipSpace(line, i = 0) {
    while (i < line.length && space(line.charCodeAt(i)))
        i++;
    return i;
}
function skipSpaceBack(line, i, to) {
    while (i > to && space(line.charCodeAt(i - 1)))
        i--;
    return i;
}
function isFencedCode(line) {
    if (line.next != 96 && line.next != 126 /* '`~' */)
        return -1;
    let pos = line.pos + 1;
    while (pos < line.text.length && line.text.charCodeAt(pos) == line.next)
        pos++;
    if (pos < line.pos + 3)
        return -1;
    if (line.next == 96)
        for (let i = pos; i < line.text.length; i++)
            if (line.text.charCodeAt(i) == 96)
                return -1;
    return pos;
}
function isBlockquote(line) {
    return line.next != 62 /* '>' */ ? -1 : line.text.charCodeAt(line.pos + 1) == 32 ? 2 : 1;
}
function isHorizontalRule(line, cx, breaking) {
    if (line.next != 42 && line.next != 45 && line.next != 95 /* '_-*' */)
        return -1;
    let count = 1;
    for (let pos = line.pos + 1; pos < line.text.length; pos++) {
        let ch = line.text.charCodeAt(pos);
        if (ch == line.next)
            count++;
        else if (!space(ch))
            return -1;
    }
    // Setext headers take precedence
    if (breaking && line.next == 45 && isSetextUnderline(line) > -1 && line.depth == cx.stack.length &&
        cx.parser.leafBlockParsers.indexOf(DefaultLeafBlocks.SetextHeading) > -1)
        return -1;
    return count < 3 ? -1 : 1;
}
function inList(cx, type) {
    for (let i = cx.stack.length - 1; i >= 0; i--)
        if (cx.stack[i].type == type)
            return true;
    return false;
}
function inAnyList(cx) {
    return inList(cx, Type.BulletList) || inList(cx, Type.OrderedList);
}
function isBulletList(line, cx, breaking) {
    return (line.next == 45 || line.next == 43 || line.next == 42 /* '-+*' */) &&
        (line.pos == line.text.length - 1 || space(line.text.charCodeAt(line.pos + 1))) &&
        (!breaking || inList(cx, Type.BulletList) || line.skipSpace(line.pos + 2) < line.text.length) ? 1 : -1;
}
function isOrderedList(line, cx, breaking) {
    let pos = line.pos, next = line.next;
    for (;;) {
        if (next >= 48 && next <= 57 /* '0-9' */)
            pos++;
        else
            break;
        if (pos == line.text.length)
            return -1;
        next = line.text.charCodeAt(pos);
    }
    if (pos == line.pos || pos > line.pos + 9 ||
        (next != 46 && next != 41 /* '.)' */) ||
        (pos < line.text.length - 1 && !space(line.text.charCodeAt(pos + 1))) ||
        breaking && !inList(cx, Type.OrderedList) &&
            (line.skipSpace(pos + 1) == line.text.length || pos > line.pos + 1 || line.next != 49 /* '1' */))
        return -1;
    return pos + 1 - line.pos;
}
function isAtxHeading(line) {
    if (line.next != 35 /* '#' */)
        return -1;
    let pos = line.pos + 1;
    while (pos < line.text.length && line.text.charCodeAt(pos) == 35)
        pos++;
    if (pos < line.text.length && line.text.charCodeAt(pos) != 32)
        return -1;
    return pos - line.pos;
}
function isSetextUnderline(line) {
    if (line.next != 45 && line.next != 61 /* '-=' */ || line.indent >= line.baseIndent + 4)
        return -1;
    let pos = line.pos + 1;
    while (pos < line.text.length && line.text.charCodeAt(pos) == line.next)
        pos++;
    let end = pos;
    while (pos < line.text.length && space(line.text.charCodeAt(pos)))
        pos++;
    return pos == line.text.length ? end : -1;
}
const EmptyLine = /^[ \t]*$/, CommentEnd = /-->/, ProcessingEnd = /\?>/;
const HTMLBlockStyle = [
    [/^<(?:script|pre|style)(?:\s|>|$)/i, /<\/(?:script|pre|style)>/i],
    [/^\s*<!--/, CommentEnd],
    [/^\s*<\?/, ProcessingEnd],
    [/^\s*<![A-Z]/, />/],
    [/^\s*<!\[CDATA\[/, /\]\]>/],
    [/^\s*<\/?(?:address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h1|h2|h3|h4|h5|h6|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|section|source|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)(?:\s|\/?>|$)/i, EmptyLine],
    [/^\s*(?:<\/[a-z][\w-]*\s*>|<[a-z][\w-]*(\s+[a-z:_][\w-.]*(?:\s*=\s*(?:[^\s"'=<>`]+|'[^']*'|"[^"]*"))?)*\s*>)\s*$/i, EmptyLine]
];
function isHTMLBlock(line, _cx, breaking) {
    if (line.next != 60 /* '<' */)
        return -1;
    let rest = line.text.slice(line.pos);
    for (let i = 0, e = HTMLBlockStyle.length - (breaking ? 1 : 0); i < e; i++)
        if (HTMLBlockStyle[i][0].test(rest))
            return i;
    return -1;
}
function getListIndent(line, pos) {
    let indentAfter = line.countIndent(pos, line.pos, line.indent);
    let skipped = line.skipSpace(pos);
    let indented = line.countIndent(skipped, pos, indentAfter);
    return indented >= indentAfter + 5 || skipped == line.text.length ? indentAfter + 1 : indented;
}
function addCodeText(marks, from, to) {
    let last = marks.length - 1;
    if (last >= 0 && marks[last].to == from && marks[last].type == Type.CodeText)
        marks[last].to = to;
    else
        marks.push(elt(Type.CodeText, from, to));
}
// Rules for parsing blocks. A return value of false means the rule
// doesn't apply here, true means it does. When true is returned and
// `p.line` has been updated, the rule is assumed to have consumed a
// leaf block. Otherwise, it is assumed to have opened a context.
const DefaultBlockParsers = {
    LinkReference: undefined,
    IndentedCode(cx, line) {
        let base = line.baseIndent + 4;
        if (line.indent < base)
            return false;
        let start = line.findColumn(base);
        let from = cx.lineStart + start, to = cx.lineStart + line.text.length;
        let marks = [], pendingMarks = [];
        addCodeText(marks, from, to);
        cx.beginOpaqueBlock();
        try {
            while (cx.nextLine() && line.depth >= cx.stack.length) {
                if (line.pos == line.text.length) { // Empty
                    addCodeText(pendingMarks, cx.lineStart - 1, cx.lineStart);
                    for (let m of line.markers)
                        pendingMarks.push(m);
                }
                else if (line.indent < base) {
                    break;
                }
                else {
                    if (pendingMarks.length) {
                        for (let m of pendingMarks) {
                            if (m.type == Type.CodeText)
                                addCodeText(marks, m.from, m.to);
                            else
                                marks.push(m);
                        }
                        pendingMarks = [];
                    }
                    addCodeText(marks, cx.lineStart - 1, cx.lineStart);
                    for (let m of line.markers)
                        marks.push(m);
                    to = cx.lineStart + line.text.length;
                    let codeStart = cx.lineStart + line.findColumn(line.baseIndent + 4);
                    if (codeStart < to)
                        addCodeText(marks, codeStart, to);
                }
            }
        }
        finally {
            cx.endOpaqueBlock();
        }
        if (pendingMarks.length) {
            pendingMarks = pendingMarks.filter(m => m.type != Type.CodeText);
            if (pendingMarks.length)
                line.markers = pendingMarks.concat(line.markers);
        }
        cx.addNode(cx.buffer.writeElements(marks, -from).finish(Type.CodeBlock, to - from), from);
        return true;
    },
    FencedCode(cx, line) {
        let fenceEnd = isFencedCode(line);
        if (fenceEnd < 0)
            return false;
        let from = cx.lineStart + line.pos, ch = line.next, len = fenceEnd - line.pos;
        let infoFrom = line.skipSpace(fenceEnd), infoTo = skipSpaceBack(line.text, line.text.length, infoFrom);
        let marks = [elt(Type.CodeMark, from, from + len)];
        if (infoFrom < infoTo)
            marks.push(elt(Type.CodeInfo, cx.lineStart + infoFrom, cx.lineStart + infoTo));
        let closed = false;
        cx.beginOpaqueBlock();
        try {
            for (let first = true, empty = true, hasLine = false; cx.nextLine() && line.depth >= cx.stack.length; first = false) {
                let i = line.pos;
                if (line.indent - line.baseIndent < 4)
                    while (i < line.text.length && line.text.charCodeAt(i) == ch)
                        i++;
                if (i - line.pos >= len && line.skipSpace(i) == line.text.length) {
                    for (let m of line.markers)
                        marks.push(m);
                    if (empty && hasLine)
                        addCodeText(marks, cx.lineStart - 1, cx.lineStart);
                    marks.push(elt(Type.CodeMark, cx.lineStart + line.pos, cx.lineStart + i));
                    closed = true;
                    break;
                }
                else {
                    hasLine = true;
                    if (!first) {
                        addCodeText(marks, cx.lineStart - 1, cx.lineStart);
                        empty = false;
                    }
                    for (let m of line.markers)
                        marks.push(m);
                    let textStart = cx.lineStart + line.basePos, textEnd = cx.lineStart + line.text.length;
                    if (textStart < textEnd) {
                        addCodeText(marks, textStart, textEnd);
                        empty = false;
                    }
                }
            }
        }
        finally {
            cx.endOpaqueBlock();
        }
        // Advance past the closing code fence only after opaque mode is lifted, so
        // container syntax on the following physical line (for example a Pandoc
        // fenced-div closer) is interpreted in its normal context.
        if (closed)
            cx.nextLine();
        cx.addNode(cx.buffer.writeElements(marks, -from)
            .finish(Type.FencedCode, cx.prevLineEnd() - from), from);
        return true;
    },
    Blockquote(cx, line) {
        let size = isBlockquote(line);
        if (size < 0)
            return false;
        cx.startContext(Type.Blockquote, line.pos);
        cx.addNode(Type.QuoteMark, cx.lineStart + line.pos, cx.lineStart + line.pos + 1);
        line.moveBase(line.pos + size);
        return null;
    },
    HorizontalRule(cx, line) {
        if (isHorizontalRule(line, cx, false) < 0)
            return false;
        let from = cx.lineStart + line.pos;
        cx.nextLine();
        cx.addNode(Type.HorizontalRule, from);
        return true;
    },
    BulletList(cx, line) {
        let size = isBulletList(line, cx, false);
        if (size < 0)
            return false;
        if (cx.block.type != Type.BulletList)
            cx.startContext(Type.BulletList, line.basePos, line.next);
        let newBase = getListIndent(line, line.pos + 1);
        cx.startContext(Type.ListItem, line.basePos, newBase - line.baseIndent);
        cx.addNode(Type.ListMark, cx.lineStart + line.pos, cx.lineStart + line.pos + size);
        line.moveBaseColumn(newBase);
        return null;
    },
    OrderedList(cx, line) {
        let size = isOrderedList(line, cx, false);
        if (size < 0)
            return false;
        if (cx.block.type != Type.OrderedList)
            cx.startContext(Type.OrderedList, line.basePos, line.text.charCodeAt(line.pos + size - 1));
        let newBase = getListIndent(line, line.pos + size);
        cx.startContext(Type.ListItem, line.basePos, newBase - line.baseIndent);
        cx.addNode(Type.ListMark, cx.lineStart + line.pos, cx.lineStart + line.pos + size);
        line.moveBaseColumn(newBase);
        return null;
    },
    ATXHeading(cx, line) {
        let size = isAtxHeading(line);
        if (size < 0)
            return false;
        let off = line.pos, from = cx.lineStart + off;
        let endOfSpace = skipSpaceBack(line.text, line.text.length, off), after = endOfSpace;
        while (after > off && line.text.charCodeAt(after - 1) == line.next)
            after--;
        if (after == endOfSpace || after == off || !space(line.text.charCodeAt(after - 1)))
            after = line.text.length;
        let buf = cx.buffer
            .write(Type.HeaderMark, 0, size)
            .writeElements(cx.parser.parseInline(line.text.slice(off + size + 1, after), from + size + 1), -from);
        if (after < line.text.length)
            buf.write(Type.HeaderMark, after - off, endOfSpace - off);
        let node = buf.finish(Type.ATXHeading, line.text.length - off);
        cx.nextLine();
        cx.addNode(node, from);
        return true;
    },
    HTMLBlock(cx, line) {
        let type = isHTMLBlock(line, cx, false);
        if (type < 0)
            return false;
        let from = cx.lineStart + line.pos, end = HTMLBlockStyle[type][1];
        let marks = [], trailing = end != EmptyLine;
        while (!end.test(line.text) && cx.nextLine()) {
            if (line.depth < cx.stack.length) {
                trailing = false;
                break;
            }
            for (let m of line.markers)
                marks.push(m);
        }
        if (trailing)
            cx.nextLine();
        let nodeType = end == CommentEnd ? Type.CommentBlock : end == ProcessingEnd ? Type.ProcessingInstructionBlock : Type.HTMLBlock;
        let to = cx.prevLineEnd();
        cx.addNode(cx.buffer.writeElements(marks, -from).finish(nodeType, to - from), from);
        return true;
    },
    SetextHeading: undefined // Specifies relative precedence for block-continue function
};
// This implements a state machine that incrementally parses link references. At each
// next line, it looks ahead to see if the line continues the reference or not. If it
// doesn't and a valid link is available ending before that line, it finishes that.
// Similarly, on `finish` (when the leaf is terminated by external circumstances), it
// creates a link reference if there's a valid reference up to the current point.
class LinkReferenceParser {
    constructor(leaf) {
        this.stage = 0 /* RefStage.Start */;
        this.elts = [];
        this.pos = 0;
        this.start = leaf.start;
        this.advance(leaf.content);
    }
    nextLine(cx, line, leaf) {
        if (this.stage == -1 /* RefStage.Failed */)
            return false;
        let content = leaf.content + "\n" + line.scrub();
        let finish = this.advance(content);
        if (finish > -1 && finish < content.length)
            return this.complete(cx, leaf, finish);
        return false;
    }
    finish(cx, leaf) {
        if ((this.stage == 2 /* RefStage.Link */ || this.stage == 3 /* RefStage.Title */) && skipSpace(leaf.content, this.pos) == leaf.content.length)
            return this.complete(cx, leaf, leaf.content.length);
        return false;
    }
    complete(cx, leaf, len) {
        cx.addLeafElement(leaf, elt(Type.LinkReference, this.start, this.start + len, this.elts));
        return true;
    }
    nextStage(elt) {
        if (elt) {
            this.pos = elt.to - this.start;
            this.elts.push(elt);
            this.stage++;
            return true;
        }
        if (elt === false)
            this.stage = -1 /* RefStage.Failed */;
        return false;
    }
    advance(content) {
        for (;;) {
            if (this.stage == -1 /* RefStage.Failed */) {
                return -1;
            }
            else if (this.stage == 0 /* RefStage.Start */) {
                if (!this.nextStage(parseLinkLabel(content, this.pos, this.start, true)))
                    return -1;
                if (content.charCodeAt(this.pos) != 58 /* ':' */)
                    return this.stage = -1 /* RefStage.Failed */;
                this.elts.push(elt(Type.LinkMark, this.pos + this.start, this.pos + this.start + 1));
                this.pos++;
            }
            else if (this.stage == 1 /* RefStage.Label */) {
                if (!this.nextStage(parseURL(content, skipSpace(content, this.pos), this.start)))
                    return -1;
            }
            else if (this.stage == 2 /* RefStage.Link */) {
                let skip = skipSpace(content, this.pos), end = 0;
                if (skip > this.pos) {
                    let title = parseLinkTitle(content, skip, this.start);
                    if (title) {
                        let titleEnd = lineEnd$1(content, title.to - this.start);
                        if (titleEnd > 0) {
                            this.nextStage(title);
                            end = titleEnd;
                        }
                    }
                }
                if (!end)
                    end = lineEnd$1(content, this.pos);
                return end > 0 && end < content.length ? end : -1;
            }
            else { // RefStage.Title
                return lineEnd$1(content, this.pos);
            }
        }
    }
}
function lineEnd$1(text, pos) {
    for (; pos < text.length; pos++) {
        let next = text.charCodeAt(pos);
        if (next == 10)
            break;
        if (!space(next))
            return -1;
    }
    return pos;
}
// Pandoc's `setextHeader` parses the inlines of the heading line and then
// requires a newline and the underline. An inline that the line opens and a
// later line of the paragraph closes (inline math over the `=` line) consumes
// that newline, so the line is no heading. The inlines are parsed over the
// paragraph text up to its first blank line, the reach of an inline.
function inlineRunsPastLine(cx, leaf) {
    let lineEnd = leaf.start + leaf.content.length;
    let text = leaf.content;
    for (let next of cx.lookahead(lineEnd + 1).lines()) {
        if (next.text.trim() == "")
            break;
        text += "\n" + next.text;
    }
    return cx.parser.parseInline(text, leaf.start).some(element => element.from < lineEnd && element.to > lineEnd);
}
class SetextHeadingParser {
    nextLine(cx, line, leaf) {
        let underline = line.depth < cx.stack.length ? -1 : isSetextUnderline(line);
        let next = line.next;
        if (underline < 0)
            return false;
        // Pandoc's Markdown reader only admits a Setext heading when the heading
        // text is the immediately preceding physical line. CommonMark admits a
        // multi-line paragraph here, but Pandoc does not. In particular, treating
        // a later `=` line as a Setext underline can consume an open `$$ ... $$`
        // expression before the inline math parser gets to see it.
        // The content is read only for an underline: that joins the lines of the
        // leaf, which must not happen for each line of a long one.
        if (cx.parser.pandocParagraphContinuation && leaf.content.includes('\n'))
            return false;
        if (cx.parser.pandocParagraphContinuation && inlineRunsPastLine(cx, leaf))
            return false;
        let underlineMark = elt(Type.HeaderMark, cx.lineStart + line.pos, cx.lineStart + underline);
        cx.nextLine();
        cx.addLeafElement(leaf, elt(next == 61 ? Type.SetextHeading1 : Type.SetextHeading2, leaf.start, cx.prevLineEnd(), [
            ...cx.parser.parseInline(leaf.content, leaf.start),
            underlineMark
        ]));
        return true;
    }
    finish() {
        return false;
    }
}
const DefaultLeafBlocks = {
    LinkReference(_, leaf) { return leaf.content.charCodeAt(0) == 91 /* '[' */ ? new LinkReferenceParser(leaf) : null; },
    SetextHeading() { return new SetextHeadingParser; }
};
const DefaultEndLeaf = [
    (p, line) => !p.parser.pandocParagraphContinuation && !line.lazyBlockquoteContinuation && isAtxHeading(line) >= 0,
    (_, line) => isFencedCode(line) >= 0,
    (p, line) => !p.parser.pandocParagraphContinuation && isBlockquote(line) >= 0,
    (p, line) => (!p.parser.pandocParagraphContinuation || inAnyList(p)) &&
        !line.lazyBlockquoteContinuation && isBulletList(line, p, true) >= 0,
    (p, line) => (!p.parser.pandocParagraphContinuation || inAnyList(p)) &&
        !line.lazyBlockquoteContinuation && isOrderedList(line, p, true) >= 0,
    (p, line) => !p.parser.pandocParagraphContinuation && !line.lazyBlockquoteContinuation && isHorizontalRule(line, p, true) >= 0,
    (p, line) => !line.lazyBlockquoteContinuation && isHTMLBlock(line, p, true) >= 0
];
const scanLineResult = { text: "", end: 0 };
/**
Block-level parsing functions get access to this context object.
*/
class BlockContext {
    /**
    @internal
    */
    constructor(
    /**
    The parser configuration used.
    */
    parser, 
    /**
    @internal
    */
    input, fragments, 
    /**
    @internal
    */
    ranges) {
        this.parser = parser;
        this.input = input;
        this.ranges = ranges;
        this.line = new Line();
        this.atEnd = false;
        /**
        For reused nodes on gaps, we can't directly put the original
        node into the tree, since that may be bigger than its parent.
        When this happens, we create a dummy tree that is replaced by
        the proper node in `injectGaps` @internal
        */
        this.reusePlaceholders = new Map;
        this.stoppedAt = null;
        this.opaqueBlockDepth = 0;
        /**
        Whether the parse of the current block depends on the open blocks
        around it. @internal
        */
        this.bound = false;
        /**
        The position up to which the rules looked for the current block
        */
        this.lookedTo = 0;
        /**
        The length of the text read so far that no tree before has the
        blocks of. It tells whoever drives the parse that a change gave
        the text another meaning.
        */
        this.anew = 0;
        /**
        The range index that absoluteLineStart points into @internal
        */
        this.rangeI = 0;
        this.to = ranges[ranges.length - 1].to;
        this.lineStart = this.absoluteLineStart = this.absoluteLineEnd = ranges[0].from;
        this.block = CompositeBlock.create(Type.Document, 0, this.lineStart, 0, 0);
        this.stack = [this.block];
        this.fragments = fragments.length ? new FragmentCursor(fragments, input) : null;
        this.readLine();
    }
    get parsedPos() {
        return this.absoluteLineStart;
    }
    /**
    True while a block parser is consuming source whose interior must not be
    interpreted as container-closing syntax by extension composite blocks.
    Fenced/indented code and raw-TeX blocks use this while advancing across
    their body lines. Container syntax that owns per-line prefixes (lists,
    blockquotes) still runs normally; extensions may opt into this signal.
    */
    get inOpaqueBlock() { return this.opaqueBlockDepth > 0; }
    /**
    @internal
    */
    beginOpaqueBlock() { this.opaqueBlockDepth++; }
    /**
    @internal
    */
    endOpaqueBlock() { this.opaqueBlockDepth--; }
    advance() {
        if (this.stoppedAt != null && this.absoluteLineStart > this.stoppedAt)
            return this.finish();
        let { line } = this;
        for (;;) {
            for (let markI = 0;;) {
                let next = line.depth < this.stack.length ? this.stack[this.stack.length - 1] : null;
                while (markI < line.markers.length && (!next || line.markers[markI].from < next.end)) {
                    let mark = line.markers[markI++];
                    this.addNode(mark.type, mark.from, mark.to);
                }
                if (!next)
                    break;
                this.finishContext();
            }
            if (line.pos < line.text.length)
                break;
            // Empty line
            if (!this.nextLine())
                return this.finish();
        }
        this.lookedTo = 0;
        this.bound = this.parser.endsOpenBlock(line.text);
        if (this.fragments && this.reuseFragment(line.basePos))
            return null;
        let from = this.absoluteLineStart, tree = this.readBlock();
        this.anew += this.absoluteLineStart - from;
        return tree;
    }
    readBlock() {
        let { line } = this;
        start: for (;;) {
            for (let type of this.parser.blockParsers)
                if (type) {
                    let result = type(this, line);
                    if (result != false) {
                        if (result == true)
                            return null;
                        line.forward();
                        continue start;
                    }
                }
            break;
        }
        if (line.pos == line.text.length)
            return this.nextLine() ? null : this.finish();
        let leaf = new LeafBlock(this.lineStart + line.pos, line.text.slice(line.pos));
        for (let parse of this.parser.leafBlockParsers)
            if (parse) {
                let parser = parse(this, leaf);
                if (parser)
                    leaf.parsers.push(parser);
            }
        lines: while (this.nextLine()) {
            if (line.pos == line.text.length)
                break;
            if (line.indent < line.baseIndent + 4) {
                for (let stop of this.parser.endLeafBlock)
                    if (stop(this, line, leaf))
                        break lines;
            }
            for (let parser of leaf.parsers)
                if (parser.nextLine(this, line, leaf))
                    return null;
            leaf.content += "\n" + line.scrub();
            for (let m of line.markers)
                leaf.marks.push(m);
        }
        this.finishLeaf(leaf);
        return null;
    }
    stopAt(pos) {
        if (this.stoppedAt != null && this.stoppedAt < pos)
            throw new RangeError("Can't move stoppedAt forward");
        this.stoppedAt = pos;
    }
    reuseFragment(start) {
        let taken = 0;
        for (let cur = this.fragments; cur && !taken; cur = cur.overlapping()) {
            if (cur.moveTo(this.absoluteLineStart + start, this.absoluteLineStart) &&
                cur.matches(this.block))
                taken = cur.takeNodes(this);
        }
        if (!taken)
            return false;
        this.absoluteLineStart += taken;
        this.lineStart = toRelative(this.absoluteLineStart, this.ranges);
        this.moveRangeI();
        if (this.absoluteLineStart < this.to) {
            this.lineStart++;
            this.absoluteLineStart++;
            this.readLine();
        }
        else {
            this.atEnd = true;
            this.readLine();
        }
        return true;
    }
    /**
    The number of parent blocks surrounding the current block. A block
    whose parser asks for this or for the [type](#BlockContext.parentType)
    of a parent is not reused where another [open](#NodeSpec.endsOpen)
    block is around it, so test the text first and ask only then.
    */
    get depth() {
        this.bound = true;
        return this.stack.length;
    }
    /**
    Get the type of the parent block at the given depth. When no
    depth is passed, return the type of the innermost parent.
    */
    parentType(depth = this.stack.length - 1) {
        this.bound = true;
        return this.parser.nodeSet.types[this.stack[depth].type];
    }
    /**
    Move to the next input line. This should only be called by
    (non-composite) [block parsers](#BlockParser.parse) that consume
    the line directly, or leaf block parser
    [`nextLine`](#LeafBlockParser.nextLine) methods when they
    consume the current line (and return true).
    */
    nextLine() {
        this.lineStart += this.line.text.length;
        if (this.absoluteLineEnd >= this.to) {
            this.absoluteLineStart = this.absoluteLineEnd;
            this.atEnd = true;
            this.readLine();
            return false;
        }
        else {
            this.lineStart++;
            this.absoluteLineStart = this.absoluteLineEnd + 1;
            this.moveRangeI();
            this.readLine();
            return true;
        }
    }
    /**
    Retrieve the text of the line after the current one, without
    actually moving the context's current line forward.
    */
    peekLine() {
        let { text, end } = this.scanLine(this.absoluteLineEnd + 1);
        this.lookedTo = Math.max(this.lookedTo, end + 1);
        return text;
    }
    /**
    Read the input from the given position on without moving the
    context. This is for rules that have to see more than the next
    line before they can tell whether a block starts here. How far
    the rule looked is stored in the
    [`lookAhead`](https://lezer.codemirror.net/docs/ref/#common.NodeProp^lookAhead)
    prop of the node, so that an incremental parse does not reuse it
    when that text changed.
    */
    lookahead(from) {
        return new Lookahead(this.input, from, to => { if (to > this.lookedTo)
            this.lookedTo = to; });
    }
    moveRangeI() {
        while (this.rangeI < this.ranges.length - 1 && this.absoluteLineStart >= this.ranges[this.rangeI].to) {
            this.rangeI++;
            this.absoluteLineStart = Math.max(this.absoluteLineStart, this.ranges[this.rangeI].from);
        }
    }
    /**
    @internal
    Collect the text for the next line.
    */
    scanLine(start) {
        let r = scanLineResult;
        r.end = start;
        if (start >= this.to) {
            r.text = "";
        }
        else {
            r.text = this.lineChunkAt(start);
            r.end += r.text.length;
            if (this.ranges.length > 1) {
                let textOffset = this.absoluteLineStart, rangeI = this.rangeI;
                while (this.ranges[rangeI].to < r.end) {
                    rangeI++;
                    let nextFrom = this.ranges[rangeI].from;
                    let after = this.lineChunkAt(nextFrom);
                    r.end = nextFrom + after.length;
                    r.text = r.text.slice(0, this.ranges[rangeI - 1].to - textOffset) + after;
                    textOffset = r.end - r.text.length;
                }
            }
        }
        return r;
    }
    /**
    @internal
    Populate this.line with the content of the next line. Skip
    leading characters covered by composite blocks.
    */
    readLine() {
        let { line } = this, { text, end } = this.scanLine(this.absoluteLineStart);
        this.absoluteLineEnd = end;
        line.reset(text);
        if (!this.inOpaqueBlock && this.parser.endsOpenBlock(text)) {
            // Whether the blocks being read go on depends on whether they are in
            // an open block
            this.bound = true;
            for (let cx of this.stack)
                cx.bound = !cx.open;
        }
        for (; line.depth < this.stack.length; line.depth++) {
            let cx = this.stack[line.depth], handler = this.parser.skipContextMarkup[cx.type];
            if (!handler)
                throw new Error("Unhandled block context " + Type[cx.type]);
            let marks = this.line.markers.length;
            if (!handler(cx, this, line)) {
                if (this.line.markers.length > marks)
                    cx.end = this.line.markers[this.line.markers.length - 1].to;
                this.contextsLookedTo(line.depth);
                line.forward();
                break;
            }
            line.forward();
        }
    }
    lineChunkAt(pos) {
        let next = this.input.chunk(pos), text;
        if (!this.input.lineChunks) {
            let eol = next.indexOf("\n");
            text = eol < 0 ? next : next.slice(0, eol);
        }
        else {
            text = next == "\n" ? "" : next;
        }
        return pos + text.length > this.to ? text.slice(0, this.to - pos) : text;
    }
    /**
    The end position of the previous line.
    */
    prevLineEnd() { return this.atEnd ? this.lineStart : this.lineStart - 1; }
    /**
    @internal
    */
    startContext(type, start, value = 0) {
        this.block = CompositeBlock.createIn(this.block, type, value, this.lineStart + start, this.lineStart + this.line.text.length, !!this.parser.endsOpen[type]);
        this.block.bound = this.bound && !this.block.open;
        this.stack.push(this.block);
    }
    /**
    Start a composite block. Should only be called from [block
    parser functions](#BlockParser.parse) that return null.
    */
    startComposite(type, start, value = 0) {
        this.startContext(this.parser.getNodeType(type), start, value);
    }
    /**
    @internal
    */
    addNode(block, from, to) {
        if (typeof block == "number")
            block = new common.Tree(this.parser.nodeSet.types[block], none, none, (to !== null && to !== void 0 ? to : this.prevLineEnd()) - from);
        this.block.addChild(block, from - this.block.from, this.lookedTo, this.bound);
    }
    /**
    @internal
    */
    addReused(node, from) {
        this.block.addChild(node, from - this.block.from, 0, node.prop(common.NodeProp.contextHash) == this.block.boundHash);
    }
    /**
    Add a block element. Can be called by [block
    parsers](#BlockParser.parse).
    */
    addElement(elt) {
        this.block.addChild(elt.toTree(this.parser.nodeSet), elt.from - this.block.from, this.lookedTo, this.bound);
    }
    /**
    Add a block element from a [leaf parser](#LeafBlockParser). This
    makes sure any extra composite block markup (such as blockquote
    markers) inside the block are also added to the syntax tree.
    */
    addLeafElement(leaf, elt) {
        this.addNode(this.buffer
            .writeElements(injectMarks(elt.children, leaf.marks), -elt.from)
            .finish(elt.type, elt.to - elt.from), elt.from);
    }
    /**
    @internal
    */
    finishContext() {
        let cx = this.stack.pop();
        let top = this.stack[this.stack.length - 1];
        top.addChild(cx.toTree(this.parser.nodeSet), cx.from - top.from, cx.lookedTo, cx.bound);
        this.block = top;
    }
    // The open contexts from `depth` on end because of the current line,
    // and what their handlers saw after it
    contextsLookedTo(depth) {
        for (let i = depth; i < this.stack.length; i++)
            this.stack[i].lookedTo = Math.max(this.stack[i].lookedTo, this.lookedTo, this.absoluteLineEnd + 1);
    }
    finish() {
        this.contextsLookedTo(1);
        while (this.stack.length > 1)
            this.finishContext();
        return this.addGaps(this.block.toTree(this.parser.nodeSet, this.lineStart));
    }
    addGaps(tree) {
        return this.ranges.length > 1 ?
            injectGaps(this.ranges, 0, tree.topNode, this.ranges[0].from, this.reusePlaceholders) : tree;
    }
    /**
    @internal
    */
    finishLeaf(leaf) {
        for (let parser of leaf.parsers)
            if (parser.finish(this, leaf))
                return;
        let inline = injectMarks(this.parser.parseInline(leaf.content, leaf.start), leaf.marks);
        this.addNode(this.buffer
            .writeElements(inline, -leaf.start)
            .finish(Type.Paragraph, leaf.content.length), leaf.start);
    }
    elt(type, from, to, children) {
        if (typeof type == "string")
            return elt(this.parser.getNodeType(type), from, to, children);
        return new TreeElement(type, from);
    }
    /**
    @internal
    */
    get buffer() { return new Buffer(this.parser.nodeSet); }
}
function injectGaps(ranges, rangeI, tree, offset, dummies) {
    let rangeEnd = ranges[rangeI].to;
    let children = [], positions = [], start = tree.from + offset;
    function movePastNext(upto, inclusive) {
        while (inclusive ? upto >= rangeEnd : upto > rangeEnd) {
            let size = ranges[rangeI + 1].from - rangeEnd;
            offset += size;
            upto += size;
            rangeI++;
            rangeEnd = ranges[rangeI].to;
        }
    }
    for (let ch = tree.firstChild; ch; ch = ch.nextSibling) {
        movePastNext(ch.from + offset, true);
        let from = ch.from + offset, node, reuse = dummies.get(ch.tree);
        if (reuse) {
            node = reuse;
        }
        else if (ch.to + offset > rangeEnd) {
            node = injectGaps(ranges, rangeI, ch, offset, dummies);
            movePastNext(ch.to + offset, false);
        }
        else {
            node = ch.toTree();
        }
        children.push(node);
        positions.push(from - start);
    }
    movePastNext(tree.to + offset, false);
    return new common.Tree(tree.type, children, positions, tree.to + offset - start, tree.tree ? tree.tree.propValues : undefined);
}
/**
A Markdown parser configuration.
*/
class MarkdownParser extends common.Parser {
    /**
    @internal
    */
    constructor(
    /**
    The parser's syntax [node
    types](https://lezer.codemirror.net/docs/ref/#common.NodeSet).
    */
    nodeSet, 
    /**
    @internal
    */
    blockParsers, 
    /**
    @internal
    */
    leafBlockParsers, 
    /**
    @internal
    */
    blockNames, 
    /**
    @internal
    */
    endLeafBlock, 
    /**
    @internal
    */
    skipContextMarkup, 
    /**
    @internal
    */
    endsOpen, 
    /**
    @internal
    */
    inlineParsers, 
    /**
    @internal
    */
    inlineNames, 
    /**
    @internal
    */
    referenceLabelBlockers, 
    /**
    @internal
    */
    lazyBlockquotes, 
    /**
    @internal
    */
    pandocParagraphContinuation, 
    /**
    @internal
    */
    wrappers, 
    /**
    @internal
    */
    nested) {
        super();
        this.nodeSet = nodeSet;
        this.blockParsers = blockParsers;
        this.leafBlockParsers = leafBlockParsers;
        this.blockNames = blockNames;
        this.endLeafBlock = endLeafBlock;
        this.skipContextMarkup = skipContextMarkup;
        this.endsOpen = endsOpen;
        this.inlineParsers = inlineParsers;
        this.inlineNames = inlineNames;
        this.referenceLabelBlockers = referenceLabelBlockers;
        this.lazyBlockquotes = lazyBlockquotes;
        this.pandocParagraphContinuation = pandocParagraphContinuation;
        this.wrappers = wrappers;
        this.nested = nested;
        /**
        @internal
        */
        this.nodeTypes = Object.create(null);
        for (let t of nodeSet.types)
            this.nodeTypes[t.name] = t.id;
        let ends = Object.values(endsOpen);
        this.endsOpenBlock = line => ends.some(end => end(line));
        this.wrapNested = !nested.length ? null : common.parseMixed((node, input) => {
            for (let nest of nested) {
                let found = nest(node, input);
                if (found)
                    return found;
            }
            return null;
        });
    }
    createParse(input, fragments, ranges) {
        let parse = new BlockContext(this, input, fragments, ranges);
        if (this.wrapNested)
            parse = this.wrapNested(parse, input, fragments, ranges);
        for (let w of this.wrappers)
            parse = w(parse, input, fragments, ranges);
        return parse;
    }
    /**
    Reconfigure the parser.
    */
    configure(spec) {
        let config = resolveConfig(spec);
        if (!config)
            return this;
        let { nodeSet, skipContextMarkup, endsOpen } = this;
        let blockParsers = this.blockParsers.slice(), leafBlockParsers = this.leafBlockParsers.slice(), blockNames = this.blockNames.slice(), inlineParsers = this.inlineParsers.slice(), inlineNames = this.inlineNames.slice(), endLeafBlock = this.endLeafBlock.slice(), referenceLabelBlockers = this.referenceLabelBlockers.slice(), lazyBlockquotes = this.lazyBlockquotes || config.lazyBlockquotes === true, pandocParagraphContinuation = this.pandocParagraphContinuation || config.pandocParagraphContinuation === true, wrappers = this.wrappers, nested = this.nested;
        if (nonEmpty(config.defineNodes)) {
            skipContextMarkup = Object.assign({}, skipContextMarkup);
            endsOpen = Object.assign({}, endsOpen);
            let nodeTypes = nodeSet.types.slice(), styles;
            for (let s of config.defineNodes) {
                let { name, block, composite, endsOpen: ends, style } = typeof s == "string" ? { name: s } : s;
                if (nodeTypes.some(t => t.name == name))
                    continue;
                if (composite)
                    skipContextMarkup[nodeTypes.length] =
                        (bl, cx, line) => composite(cx, line, bl.value, bl);
                if (ends)
                    endsOpen[nodeTypes.length] = ends;
                let id = nodeTypes.length;
                let group = composite ? ["Block", "BlockContext"] : !block ? undefined
                    : name == "ATXHeading" || name == "SetextHeading1" || name == "SetextHeading2"
                        ? ["Block", "LeafBlock", "Heading"]
                        : ["Block", "LeafBlock"];
                nodeTypes.push(common.NodeType.define({
                    id,
                    name,
                    props: group && [[common.NodeProp.group, group]]
                }));
                if (style) {
                    if (!styles)
                        styles = {};
                    if (Array.isArray(style) || style instanceof highlight.Tag)
                        styles[name] = style;
                    else
                        Object.assign(styles, style);
                }
            }
            nodeSet = new common.NodeSet(nodeTypes);
            if (styles)
                nodeSet = nodeSet.extend(highlight.styleTags(styles));
        }
        if (nonEmpty(config.props))
            nodeSet = nodeSet.extend(...config.props);
        if (nonEmpty(config.remove)) {
            for (let rm of config.remove) {
                let block = this.blockNames.indexOf(rm), inline = this.inlineNames.indexOf(rm);
                if (block > -1)
                    blockParsers[block] = leafBlockParsers[block] = undefined;
                if (inline > -1)
                    inlineParsers[inline] = undefined;
            }
        }
        if (nonEmpty(config.parseBlock)) {
            for (let spec of config.parseBlock) {
                let found = blockNames.indexOf(spec.name);
                if (found > -1) {
                    blockParsers[found] = spec.parse;
                    leafBlockParsers[found] = spec.leaf;
                }
                else {
                    let pos = spec.before ? findName(blockNames, spec.before)
                        : spec.after ? findName(blockNames, spec.after) + 1 : blockNames.length - 1;
                    blockParsers.splice(pos, 0, spec.parse);
                    leafBlockParsers.splice(pos, 0, spec.leaf);
                    blockNames.splice(pos, 0, spec.name);
                }
                if (spec.endLeaf)
                    endLeafBlock.push(spec.endLeaf);
            }
        }
        if (nonEmpty(config.parseInline)) {
            for (let spec of config.parseInline) {
                let found = inlineNames.indexOf(spec.name);
                if (found > -1) {
                    inlineParsers[found] = spec.parse;
                }
                else {
                    let pos = spec.before ? findName(inlineNames, spec.before)
                        : spec.after ? findName(inlineNames, spec.after) + 1 : inlineNames.length - 1;
                    inlineParsers.splice(pos, 0, spec.parse);
                    inlineNames.splice(pos, 0, spec.name);
                }
            }
        }
        if (nonEmpty(config.referenceLabelBlockers)) {
            for (let name of config.referenceLabelBlockers) {
                if (!referenceLabelBlockers.includes(name))
                    referenceLabelBlockers.push(name);
            }
        }
        if (config.wrap)
            wrappers = wrappers.concat(config.wrap);
        if (nonEmpty(config.nest))
            nested = nested.concat(config.nest);
        return new MarkdownParser(nodeSet, blockParsers, leafBlockParsers, blockNames, endLeafBlock, skipContextMarkup, endsOpen, inlineParsers, inlineNames, referenceLabelBlockers, lazyBlockquotes, pandocParagraphContinuation, wrappers, nested);
    }
    /**
    @internal
    */
    getNodeType(name) {
        let found = this.nodeTypes[name];
        if (found == null)
            throw new RangeError(`Unknown node type '${name}'`);
        return found;
    }
    /**
    Parse the given piece of inline text at the given offset,
    returning an array of [`Element`](#Element) objects representing
    the inline content.
    */
    parseInline(text, offset) {
        let cx = new InlineContext(this, text, offset);
        outer: for (let pos = offset; pos < cx.end;) {
            let next = cx.char(pos);
            for (let token of this.inlineParsers)
                if (token) {
                    let result = token(cx, next, pos);
                    if (result >= 0) {
                        pos = result;
                        continue outer;
                    }
                }
            pos++;
        }
        return cx.resolveMarkers(0);
    }
    /**
    Whether the next inline token is a semantic node that Pandoc gives
    precedence over a reference link label. Only the token at `pos` matters;
    parsing the rest of the paragraph here repeats work for every label.
    */
    referenceLabelBlockedAt(cx, pos) {
        if (!this.referenceLabelBlockers.length)
            return false;
        let probe = new InlineContext(this, cx.text, cx.offset);
        let next = probe.char(pos);
        for (let token of this.inlineParsers)
            if (token && token(probe, next, pos) >= 0)
                break;
        let first = probe.resolveMarkers(0).find(element => element.from == pos);
        return first != null && this.referenceLabelBlockers.includes(this.nodeSet.types[first.type].name);
    }
}
function nonEmpty(a) {
    return a != null && a.length > 0;
}
function resolveConfig(spec) {
    if (!Array.isArray(spec))
        return spec;
    if (spec.length == 0)
        return null;
    let conf = resolveConfig(spec[0]);
    if (spec.length == 1)
        return conf;
    let rest = resolveConfig(spec.slice(1));
    if (!rest || !conf)
        return conf || rest;
    let conc = (a, b) => (a || none).concat(b || none);
    let wrapA = conf.wrap, wrapB = rest.wrap;
    return {
        props: conc(conf.props, rest.props),
        defineNodes: conc(conf.defineNodes, rest.defineNodes),
        parseBlock: conc(conf.parseBlock, rest.parseBlock),
        parseInline: conc(conf.parseInline, rest.parseInline),
        referenceLabelBlockers: conc(conf.referenceLabelBlockers, rest.referenceLabelBlockers),
        lazyBlockquotes: conf.lazyBlockquotes === true || rest.lazyBlockquotes === true,
        pandocParagraphContinuation: conf.pandocParagraphContinuation === true || rest.pandocParagraphContinuation === true,
        remove: conc(conf.remove, rest.remove),
        nest: conc(conf.nest, rest.nest),
        wrap: !wrapA ? wrapB : !wrapB ? wrapA :
            (inner, input, fragments, ranges) => wrapA(wrapB(inner, input, fragments, ranges), input, fragments, ranges)
    };
}
function findName(names, name) {
    let found = names.indexOf(name);
    if (found < 0)
        throw new RangeError(`Position specified relative to unknown parser ${name}`);
    return found;
}
let nodeTypes = [common.NodeType.none];
for (let i = 1, name; name = Type[i]; i++) {
    nodeTypes[i] = common.NodeType.define({
        id: i,
        name,
        props: i == Type.ATXHeading
            ? [[common.NodeProp.group, ["Block", "LeafBlock", "Heading"]]]
            : i >= Type.Escape
                ? []
                : [[common.NodeProp.group, i in DefaultSkipMarkup ? ["Block", "BlockContext"] : ["Block", "LeafBlock"]]],
        top: name == "Document"
    });
}
const none = [];
class Buffer {
    constructor(nodeSet) {
        this.nodeSet = nodeSet;
        this.content = [];
        this.nodes = [];
    }
    write(type, from, to, children = 0) {
        this.content.push(type, from, to, 4 + children * 4);
        return this;
    }
    writeElements(elts, offset = 0) {
        for (let e of elts)
            e.writeTo(this, offset);
        return this;
    }
    finish(type, length) {
        return common.Tree.build({
            buffer: this.content,
            nodeSet: this.nodeSet,
            reused: this.nodes,
            topID: type,
            length
        });
    }
}
/**
Elements are used to compose syntax nodes during parsing.
*/
class Element {
    /**
    @internal
    */
    constructor(
    /**
    The node's
    [id](https://lezer.codemirror.net/docs/ref/#common.NodeType.id).
    */
    type, 
    /**
    The start of the node, as an offset from the start of the document.
    */
    from, 
    /**
    The end of the node.
    */
    to, 
    /**
    The node's child nodes @internal
    */
    children = none) {
        this.type = type;
        this.from = from;
        this.to = to;
        this.children = children;
    }
    /**
    @internal
    */
    writeTo(buf, offset) {
        let startOff = buf.content.length;
        buf.writeElements(this.children, offset);
        buf.content.push(this.type, this.from + offset, this.to + offset, buf.content.length + 4 - startOff);
    }
    /**
    @internal
    */
    toTree(nodeSet) {
        return new Buffer(nodeSet).writeElements(this.children, -this.from).finish(this.type, this.to - this.from);
    }
}
class TreeElement {
    constructor(tree, from) {
        this.tree = tree;
        this.from = from;
    }
    get to() { return this.from + this.tree.length; }
    get type() { return this.tree.type.id; }
    get children() { return none; }
    writeTo(buf, offset) {
        buf.nodes.push(this.tree);
        buf.content.push(buf.nodes.length - 1, this.from + offset, this.to + offset, -1);
    }
    toTree() { return this.tree; }
}
function elt(type, from, to, children) {
    return new Element(type, from, to, children);
}
const EmphasisUnderscore = { resolve: "Emphasis", mark: "EmphasisMark" };
const EmphasisAsterisk = { resolve: "Emphasis", mark: "EmphasisMark" };
// Pandoc's Markdown emphasis parser is not CommonMark's delimiter-run
// resolver. In `one`, a `**` encountered inside a single-star enclosure is
// parsed by `two`; when that nested strong opener has no `**` closer, `two`
// consumes the remainder literally and the outer single-star enclosure also
// fails. Thus `*a**b*` is literal in Pandoc, rather than one Emphasis node.
//
// Reference implementation: Pandoc 3.10.2 commit
// f2ee5dfee866aab007a33552acc6bc01810c6918,
// Text/Pandoc/Readers/Markdown.hs `enclosure`, `one`, `two`, and `ender`
// (around lines 1680-1735).
function pandocSingleAsteriskHasCloser(text, start) {
    let pos = start + 1;
    function skipCodeSpan(at) {
        if (text.charCodeAt(at) != 96 /* ` */)
            return at;
        let width = 1;
        while (text.charCodeAt(at + width) == 96)
            width++;
        let close = text.indexOf("`".repeat(width), at + width);
        return close < 0 ? at : close + width;
    }
    function nextStrongClose(at) {
        for (let i = at; i < text.length;) {
            if (text.charCodeAt(i) == 92 /* \\ */) {
                i += 2;
                continue;
            }
            let codeEnd = skipCodeSpan(i);
            if (codeEnd != i) {
                i = codeEnd;
                continue;
            }
            if (text.charCodeAt(i) == 42 /* * */) {
                let run = 1;
                while (text.charCodeAt(i + run) == 42)
                    run++;
                if (run >= 2)
                    return i + 2;
                i += run;
            }
            else {
                i++;
            }
        }
        return -1;
    }
    while (pos < text.length) {
        if (text.charCodeAt(pos) == 92 /* \\ */) {
            pos += 2;
            continue;
        }
        let codeEnd = skipCodeSpan(pos);
        if (codeEnd != pos) {
            pos = codeEnd;
            continue;
        }
        if (text.charCodeAt(pos) != 42 /* * */) {
            pos++;
            continue;
        }
        let run = 1;
        while (text.charCodeAt(pos + run) == 42)
            run++;
        if (run == 1 || run >= 3)
            return true;
        // Exactly `**`: Pandoc's `one` delegates to `two`. If that nested strong
        // cannot close, it consumes the rest and prevents this outer emphasis from
        // closing as well.
        let nestedEnd = nextStrongClose(pos + 2);
        if (nestedEnd < 0)
            return false;
        pos = nestedEnd;
    }
    return false;
}
const LinkStart = {}, ImageStart = {};
class InlineDelimiter {
    constructor(type, from, to, side) {
        this.type = type;
        this.from = from;
        this.to = to;
        this.side = side;
    }
}
const Escapable = "!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~";
let Punctuation = /[!"#$%&'()*+,\-.\/:;<=>?@\[\\\]^_`{|}~\xA1\u2010-\u2027]/;
try {
    Punctuation = new RegExp("[\\p{S}|\\p{P}]", "u");
}
catch (_) { }
const DefaultInline = {
    Escape(cx, next, start) {
        if (next != 92 /* '\\' */ || start == cx.end - 1)
            return -1;
        let escaped = cx.char(start + 1);
        for (let i = 0; i < Escapable.length; i++)
            if (Escapable.charCodeAt(i) == escaped)
                return cx.append(elt(Type.Escape, start, start + 2));
        return -1;
    },
    Entity(cx, next, start) {
        if (next != 38 /* '&' */)
            return -1;
        let m = /^(?:#\d+|#x[a-f\d]+|\w+);/i.exec(cx.slice(start + 1, start + 31));
        return m ? cx.append(elt(Type.Entity, start, start + 1 + m[0].length)) : -1;
    },
    InlineCode(cx, next, start) {
        if (next != 96 /* '`' */ || start && cx.char(start - 1) == 96)
            return -1;
        let pos = start + 1;
        while (pos < cx.end && cx.char(pos) == 96)
            pos++;
        let size = pos - start, curSize = 0;
        for (; pos < cx.end; pos++) {
            if (cx.char(pos) == 96) {
                curSize++;
                if (curSize == size && cx.char(pos + 1) != 96)
                    return cx.append(elt(Type.InlineCode, start, pos + 1, [
                        elt(Type.CodeMark, start, start + size),
                        elt(Type.CodeMark, pos + 1 - size, pos + 1)
                    ]));
            }
            else {
                curSize = 0;
            }
        }
        return -1;
    },
    HTMLTag(cx, next, start) {
        if (next != 60 /* '<' */ || start == cx.end - 1)
            return -1;
        let after = cx.slice(start + 1, cx.end);
        let url = /^(?:[a-z][-\w+.]+:[^\s>]+|[a-z\d.!#$%&'*+/=?^_`{|}~-]+@[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?(?:\.[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?)*)>/i.exec(after);
        if (url) {
            return cx.append(elt(Type.Autolink, start, start + 1 + url[0].length, [
                elt(Type.LinkMark, start, start + 1),
                // url[0] includes the closing bracket, so exclude it from this slice
                elt(Type.URL, start + 1, start + url[0].length),
                elt(Type.LinkMark, start + url[0].length, start + 1 + url[0].length)
            ]));
        }
        let comment = /^!--(?!-?>)[\s\S]*?-->/.exec(after);
        if (comment)
            return cx.append(elt(Type.Comment, start, start + 1 + comment[0].length));
        let procInst = /^\?[^]*?\?>/.exec(after);
        if (procInst)
            return cx.append(elt(Type.ProcessingInstruction, start, start + 1 + procInst[0].length));
        let m = /^(?:![A-Z][^]*?>|!\[CDATA\[[^]*?\]\]>|\/\s*[a-zA-Z][\w-]*\s*>|\s*[a-zA-Z][\w-]*(\s+[a-zA-Z:_][\w-.:]*(?:\s*=\s*(?:[^\s"'=<>`]+|'[^']*'|"[^"]*"))?)*\s*(\/\s*)?>)/.exec(after);
        if (!m)
            return -1;
        return cx.append(elt(Type.HTMLTag, start, start + 1 + m[0].length));
    },
    Emphasis(cx, next, start) {
        if (next != 95 && next != 42)
            return -1;
        let pos = start + 1;
        while (cx.char(pos) == next)
            pos++;
        let before = cx.slice(start - 1, start), after = cx.slice(pos, pos + 1);
        let pBefore = Punctuation.test(before), pAfter = Punctuation.test(after);
        let sBefore = /\s|^$/.test(before), sAfter = /\s|^$/.test(after);
        let leftFlanking = !sAfter && (!pAfter || sBefore || pBefore);
        let rightFlanking = !sBefore && (!pBefore || sAfter || pAfter);
        let canOpen = leftFlanking && (next == 42 || !rightFlanking || pBefore);
        let canClose = rightFlanking && (next == 42 || !leftFlanking || pAfter);
        if (next == 42 && pos == start + 1 && canOpen &&
            !pandocSingleAsteriskHasCloser(cx.text, start - cx.offset))
            canOpen = false;
        return cx.append(new InlineDelimiter(next == 95 ? EmphasisUnderscore : EmphasisAsterisk, start, pos, (canOpen ? 1 /* Mark.Open */ : 0 /* Mark.None */) | (canClose ? 2 /* Mark.Close */ : 0 /* Mark.None */)));
    },
    HardBreak(cx, next, start) {
        if (next == 92 /* '\\' */ && cx.char(start + 1) == 10 /* '\n' */)
            return cx.append(elt(Type.HardBreak, start, start + 2));
        if (next == 32) {
            let pos = start + 1;
            while (cx.char(pos) == 32)
                pos++;
            if (cx.char(pos) == 10 && pos >= start + 2)
                return cx.append(elt(Type.HardBreak, start, pos + 1));
        }
        return -1;
    },
    Link(cx, next, start) {
        return next == 91 /* '[' */ ? cx.append(new InlineDelimiter(LinkStart, start, start + 1, 1 /* Mark.Open */)) : -1;
    },
    Image(cx, next, start) {
        return next == 33 /* '!' */ && cx.char(start + 1) == 91 /* '[' */
            ? cx.append(new InlineDelimiter(ImageStart, start, start + 2, 1 /* Mark.Open */)) : -1;
    },
    LinkEnd(cx, next, start) {
        if (next != 93 /* ']' */)
            return -1;
        // Scanning back to the next link/image start marker
        for (let i = cx.parts.length - 1; i >= 0; i--) {
            let part = cx.parts[i];
            if (part instanceof InlineDelimiter && (part.type == LinkStart || part.type == ImageStart)) {
                // If this one has been set invalid (because it would produce
                // a nested link) or there's no valid link here ignore both.
                if (!part.side || cx.skipSpace(part.to) == start && !/[(\[]/.test(cx.slice(start + 1, start + 2))) {
                    cx.parts[i] = null;
                    return -1;
                }
                // Finish the content and replace the entire range in
                // this.parts with the link/image node.
                let content = cx.takeContent(i);
                let link = cx.parts[i] = finishLink(cx, content, part.type == LinkStart ? Type.Link : Type.Image, part.from, start + 1);
                cx.discardLinkCompanionDelimiters(part.from, part.to);
                // Set any open-link markers before this link to invalid.
                if (part.type == LinkStart)
                    for (let j = 0; j < i; j++) {
                        let p = cx.parts[j];
                        if (p instanceof InlineDelimiter && p.type == LinkStart)
                            p.side = 0 /* Mark.None */;
                    }
                return link.to;
            }
        }
        return -1;
    }
};
function finishLink(cx, content, type, start, startPos) {
    let { text } = cx, next = cx.char(startPos), endPos = startPos;
    content.unshift(elt(Type.LinkMark, start, start + (type == Type.Image ? 2 : 1)));
    content.push(elt(Type.LinkMark, startPos - 1, startPos));
    if (next == 40 /* '(' */) {
        let pos = cx.skipSpace(startPos + 1);
        let dest = parseURL(text, pos - cx.offset, cx.offset), title;
        if (dest) {
            pos = cx.skipSpace(dest.to);
            // The destination and title must be separated by whitespace
            if (pos != dest.to) {
                title = parseLinkTitle(text, pos - cx.offset, cx.offset);
                if (title)
                    pos = cx.skipSpace(title.to);
            }
        }
        if (cx.char(pos) == 41 /* ')' */) {
            content.push(elt(Type.LinkMark, startPos, startPos + 1));
            endPos = pos + 1;
            if (dest)
                content.push(dest);
            if (title)
                content.push(title);
            content.push(elt(Type.LinkMark, pos, endPos));
        }
    }
    else if (next == 91 /* '[' */) {
        // Pandoc referenceLink performs a look-ahead for `normalCite` before it
        // consumes a following reference label. The fork exposes that precedence
        // generically through `referenceLabelBlockers` so the link parser reuses
        // the configured citation grammar instead of restating it here.
        let label = parseLinkLabel(text, startPos - cx.offset, cx.offset, false);
        if (label && !cx.parser.referenceLabelBlockedAt(cx, startPos)) {
            // Pandoc `referenceLink` reparses the raw reference label with the
            // inline grammar for its fallback representation (`parsedRaw <-
            // parseFromString' inlines raw'`). Preserve those semantic children in
            // the Lezer LinkLabel node instead of treating it as opaque source.
            let innerFrom = label.from + 1, innerTo = label.to - 1;
            let parsedLabel = cx.elt("LinkLabel", label.from, label.to, cx.parser.parseInline(cx.slice(innerFrom, innerTo), innerFrom));
            content.push(parsedLabel);
            endPos = parsedLabel.to;
        }
    }
    return elt(type, start, endPos, content);
}
// These return `null` when falling off the end of the input, `false`
// when parsing fails otherwise (for use in the incremental link
// reference parser).
function parseURL(text, start, offset) {
    let next = text.charCodeAt(start);
    if (next == 60 /* '<' */) {
        for (let pos = start + 1; pos < text.length; pos++) {
            let ch = text.charCodeAt(pos);
            if (ch == 62 /* '>' */)
                return elt(Type.URL, start + offset, pos + 1 + offset);
            if (ch == 60 || ch == 10 /* '<\n' */)
                return false;
        }
        return null;
    }
    else {
        let depth = 0, pos = start;
        for (let escaped = false; pos < text.length; pos++) {
            let ch = text.charCodeAt(pos);
            if (space(ch)) {
                break;
            }
            else if (escaped) {
                escaped = false;
            }
            else if (ch == 40 /* '(' */) {
                depth++;
            }
            else if (ch == 41 /* ')' */) {
                if (!depth)
                    break;
                depth--;
            }
            else if (ch == 92 /* '\\' */) {
                escaped = true;
            }
        }
        return pos > start ? elt(Type.URL, start + offset, pos + offset) : pos == text.length ? null : false;
    }
}
function parseLinkTitle(text, start, offset) {
    let next = text.charCodeAt(start);
    if (next != 39 && next != 34 && next != 40 /* '"\'(' */)
        return false;
    let end = next == 40 ? 41 : next;
    for (let pos = start + 1, escaped = false; pos < text.length; pos++) {
        let ch = text.charCodeAt(pos);
        if (escaped)
            escaped = false;
        else if (ch == end)
            return elt(Type.LinkTitle, start + offset, pos + 1 + offset);
        else if (ch == 92 /* '\\' */)
            escaped = true;
    }
    return null;
}
function parseLinkLabel(text, start, offset, requireNonWS) {
    for (let escaped = false, pos = start + 1, end = Math.min(text.length, pos + 999); pos < end; pos++) {
        let ch = text.charCodeAt(pos);
        if (escaped)
            escaped = false;
        else if (ch == 93 /* ']' */)
            return requireNonWS ? false : elt(Type.LinkLabel, start + offset, pos + 1 + offset);
        else {
            if (requireNonWS && !space(ch))
                requireNonWS = false;
            if (ch == 91 /* '[' */)
                return false;
            else if (ch == 92 /* '\\' */)
                escaped = true;
        }
    }
    return null;
}
/**
Inline parsing functions get access to this context, and use it to
read the content and emit syntax nodes.
*/
class InlineContext {
    /**
    @internal
    */
    constructor(
    /**
    The parser that is being used.
    */
    parser, 
    /**
    The text of this inline section.
    */
    text, 
    /**
    The starting offset of the section in the document.
    */
    offset) {
        this.parser = parser;
        this.text = text;
        this.offset = offset;
        /**
        @internal
        */
        this.parts = [];
    }
    /**
    Get the character code at the given (document-relative)
    position.
    */
    char(pos) { return pos >= this.end ? -1 : this.text.charCodeAt(pos - this.offset); }
    /**
    The position of the end of this inline section.
    */
    get end() { return this.offset + this.text.length; }
    /**
    Get a substring of this inline section. Again uses
    document-relative positions.
    */
    slice(from, to) { return this.text.slice(from - this.offset, to - this.offset); }
    /**
    @internal
    */
    append(elt) {
        this.parts.push(elt);
        return elt.to;
    }
    /**
    Add a [delimiter](#DelimiterType) at this given position. `open`
    and `close` indicate whether this delimiter is opening, closing,
    or both. Returns the end of the delimiter, for convenient
    returning from [parse functions](#InlineParser.parse).
    */
    addDelimiter(type, from, to, open, close) {
        return this.append(new InlineDelimiter(type, from, to, (open ? 1 /* Mark.Open */ : 0 /* Mark.None */) | (close ? 2 /* Mark.Close */ : 0 /* Mark.None */)));
    }
    /**
    Returns true when there is an unmatched link or image opening
    token before the current position.
    */
    get hasOpenLink() {
        for (let i = this.parts.length - 1; i >= 0; i--) {
            let part = this.parts[i];
            if (part instanceof InlineDelimiter && (part.type == LinkStart || part.type == ImageStart))
                return true;
        }
        return false;
    }
    /**
    Add an inline element. Returns the end of the element.
    */
    addElement(elt) {
        return this.append(elt);
    }
    /**
    Resolve markers between this.parts.length and from, wrapping matched markers in the
    appropriate node and updating the content of this.parts. @internal
    */
    resolveMarkers(from) {
        // Scan forward, looking for closing tokens
        for (let i = from; i < this.parts.length; i++) {
            let close = this.parts[i];
            if (!(close instanceof InlineDelimiter && close.type.resolve && (close.side & 2 /* Mark.Close */)))
                continue;
            let emp = close.type == EmphasisUnderscore || close.type == EmphasisAsterisk;
            let closeSize = close.to - close.from;
            let open, j = i - 1;
            // Continue scanning for a matching opening token
            for (; j >= from; j--) {
                let part = this.parts[j];
                if (part instanceof InlineDelimiter && (part.side & 1 /* Mark.Open */) && part.type == close.type &&
                    // Ignore emphasis delimiters where the character count doesn't match
                    !(emp && ((close.side & 1 /* Mark.Open */) || (part.side & 2 /* Mark.Close */)) &&
                        (part.to - part.from + closeSize) % 3 == 0 && ((part.to - part.from) % 3 || closeSize % 3))) {
                    open = part;
                    break;
                }
            }
            if (!open)
                continue;
            let type = close.type.resolve, content = [];
            let start = open.from, end = close.to;
            // Emphasis marker effect depends on the character count. Size consumed is minimum of the two
            // markers.
            if (emp) {
                let size = Math.min(2, open.to - open.from, closeSize);
                start = open.to - size;
                end = close.from + size;
                type = size == 1 ? "Emphasis" : "StrongEmphasis";
            }
            // Move the covered region into content, optionally adding marker nodes
            if (open.type.mark)
                content.push(this.elt(open.type.mark, start, open.to));
            for (let k = j + 1; k < i; k++) {
                if (this.parts[k] instanceof Element)
                    content.push(this.parts[k]);
                this.parts[k] = null;
            }
            if (close.type.mark)
                content.push(this.elt(close.type.mark, close.from, end));
            let element = this.elt(type, start, end, content);
            // If there are leftover emphasis marker characters, shrink the close/open markers. Otherwise, clear them.
            this.parts[j] = emp && open.from != start ? new InlineDelimiter(open.type, open.from, start, open.side) : null;
            let keep = this.parts[i] = emp && close.to != end ? new InlineDelimiter(close.type, end, close.to, close.side) : null;
            // Insert the new element in this.parts
            if (keep)
                this.parts.splice(i, 0, element);
            else
                this.parts[i] = element;
        }
        // Collect the elements remaining in this.parts into an array.
        let result = [];
        for (let i = from; i < this.parts.length; i++) {
            let part = this.parts[i];
            if (part instanceof Element)
                result.push(part);
        }
        return result;
    }
    /**
    Find an opening delimiter of the given type. Returns `null` if
    no delimiter is found, or an index that can be passed to
    [`takeContent`](#InlineContext.takeContent) otherwise.
    */
    findOpeningDelimiter(type) {
        for (let i = this.parts.length - 1; i >= 0; i--) {
            let part = this.parts[i];
            if (part instanceof InlineDelimiter && part.type == type && (part.side & 1 /* Mark.Open */))
                return i;
        }
        return null;
    }
    /**
    Find the nearest unmatched standard Markdown link opening delimiter.
    Pandoc extensions such as bracketed spans share the same `[` opener as
    links and need to observe which openings the link parser has already
    consumed, rather than maintaining an independent delimiter stack.
    */
    findOpeningLinkDelimiter() { return this.findOpeningDelimiter(LinkStart); }
    /**
    Remove all inline elements and delimiters starting from the
    given index (which you should get from
    [`findOpeningDelimiter`](#InlineContext.findOpeningDelimiter),
    resolve delimiters inside of them, and return them as an array
    of elements.
    */
    takeContent(startIndex) {
        let content = this.resolveMarkers(startIndex);
        this.parts.length = startIndex;
        return content;
    }
    /**
    Return the delimiter at the given index. Mostly useful to get
    additional info out of a delimiter index returned by
    [`findOpeningDelimiter`](#InlineContext.findOpeningDelimiter).
    Returns null if there is no delimiter at this index.
    */
    getDelimiterAt(index) {
        let part = this.parts[index];
        return part instanceof InlineDelimiter ? part : null;
    }
    /**
    Invalidate an unmatched delimiter without discarding the content parsed
    after it. Fork extensions use this when the reference grammar has parsed
    far enough to prove that a speculative opener must backtrack to literal
    source (for example Pandoc `inlineNote` followed by link syntax).
    */
    discardDelimiter(index) {
        if (this.parts[index] instanceof InlineDelimiter)
            this.parts[index] = null;
    }
    /**
    Invalidate extension delimiters that share a source opener with a link
    which has just been recognized. Fork extensions call this too because
    Pandoc's readable-path link parser can recognize a link before the
    default Lezer LinkEnd parser runs.
    */
    discardLinkCompanionDelimiters(from, to) {
        for (let i = 0; i < this.parts.length; i++) {
            let part = this.parts[i];
            if (part instanceof InlineDelimiter && part.type.consumeWithLink &&
                part.from == from && part.to == to)
                this.parts[i] = null;
        }
    }
    /**
    Remove the standard Markdown LinkStart delimiter at an exact source
    opener. Extensions such as Pandoc footnote references initially let the
    Link parser observe `[` as a fallback, but must invalidate that fallback
    once their higher-precedence construct succeeds.
    */
    discardOpeningLinkDelimiter(from, to) {
        for (let i = 0; i < this.parts.length; i++) {
            let part = this.parts[i];
            if (part instanceof InlineDelimiter && part.type == LinkStart &&
                part.from == from && part.to == to)
                this.parts[i] = null;
        }
    }
    /**
    Skip space after the given (document) position, returning either
    the position of the next non-space character or the end of the
    section.
    */
    skipSpace(from) { return skipSpace(this.text, from - this.offset) + this.offset; }
    elt(type, from, to, children) {
        if (typeof type == "string")
            return elt(this.parser.getNodeType(type), from, to, children);
        return new TreeElement(type, from);
    }
}
/**
The opening delimiter type used by the standard link parser.
*/
InlineContext.linkStart = LinkStart;
/**
Opening delimiter type used for standard images.
*/
InlineContext.imageStart = ImageStart;
function injectMarks(elements, marks) {
    if (!marks.length)
        return elements;
    if (!elements.length)
        return marks;
    let elts = elements.slice(), eI = 0;
    for (let mark of marks) {
        while (eI < elts.length && elts[eI].to < mark.to)
            eI++;
        if (eI < elts.length && elts[eI].from < mark.from) {
            let e = elts[eI];
            if (e instanceof Element)
                elts[eI] = new Element(e.type, e.from, e.to, injectMarks(e.children, [mark]));
        }
        else {
            elts.splice(eI++, 0, mark);
        }
    }
    return elts;
}
// These are blocks that can span blank lines, and should thus only be
// reused if their next sibling is also being reused.
const NotLast = [Type.CodeBlock, Type.ListItem, Type.OrderedList, Type.BulletList];
class FragmentCursor {
    constructor(fragments, input) {
        this.fragments = fragments;
        this.input = input;
        // Index into fragment array
        this.i = 0;
        // Active fragment
        this.fragment = null;
        this.fragmentEnd = -1;
        // Cursor into the current fragment, if any. When `moveTo` returns
        // true, this points at the first block after `pos`.
        this.cursor = null;
        this.rest = null;
        if (fragments.length)
            this.fragment = fragments[this.i++];
    }
    nextFragment() {
        this.fragment = this.i < this.fragments.length ? this.fragments[this.i++] : null;
        this.cursor = null;
        this.fragmentEnd = -1;
        this.rest = null;
    }
    // The fragments after this one, when they begin before it ends. The tree of
    // a stopped parse (`TreeFragment.addTree`) lies over the fragments of the
    // tree before it and cuts the block at its end, which the older tree can
    // hold whole.
    overlapping() {
        if (!this.rest && this.fragment && this.i < this.fragments.length &&
            this.fragments[this.i].from < this.fragment.to)
            this.rest = new FragmentCursor(this.fragments.slice(this.i), this.input);
        return this.rest;
    }
    moveTo(pos, lineStart) {
        while (this.fragment && this.fragment.to <= pos)
            this.nextFragment();
        if (!this.fragment || this.fragment.from > (pos ? pos - 1 : 0))
            return false;
        if (this.fragmentEnd < 0) {
            let end = this.fragment.to;
            while (end > 0 && this.input.read(end - 1, end) != "\n")
                end--;
            this.fragmentEnd = end ? end - 1 : 0;
        }
        let c = this.cursor;
        if (!c) {
            c = this.cursor = this.fragment.tree.cursor(common.IterMode.IncludeAnonymous | common.IterMode.IgnoreMounts);
            c.firstChild();
        }
        let rPos = pos + this.fragment.offset;
        while (c.to <= rPos)
            if (!c.parent())
                return false;
        for (;;) {
            // An open start at the start of the line can be the rest of a line
            // whose indentation was deleted
            if (c.from >= rPos)
                return this.fragment.from + (this.fragment.openStart ? 1 : 0) <= lineStart;
            if (!c.childAfter(rPos))
                return false;
        }
    }
    matches(block) {
        let tree = this.cursor.tree;
        while (tree && tree.type.isAnonymous && tree.children[0] instanceof common.Tree)
            tree = tree.children[0];
        return tree && block.takes(tree);
    }
    // Take the nodes of the old tree that are still valid. A long run of
    // blocks is stored as balanced groups, which are anonymous nodes. A group
    // whose blocks are all valid is taken as it is, so that the number of
    // nodes an edit touches depends on the depth of the tree and not on the
    // number of blocks, and so that everything that compares trees by
    // identity (nested parses, decorations) can skip what did not change.
    takeNodes(cx) {
        var _a;
        let cur = this.cursor, off = this.fragment.offset;
        let fragEnd = Math.min(this.fragmentEnd - (this.fragment.openEnd ? 1 : 0), cx.to);
        let start = cx.absoluteLineStart;
        // The last block of each node that was taken, with the child count after it
        let taken = [];
        let blockI = cx.block.children.length, end = start;
        // A node that looked past its end depends on the text up to there. At
        // the end of the document it can have looked at the end itself.
        let lookEnd = this.fragment.to + (this.fragment.openEnd ? 0 : 1);
        scan: for (;;) {
            let lookAhead = ((_a = cur.tree) === null || _a === void 0 ? void 0 : _a.prop(common.NodeProp.lookAhead)) || 0, group = cur.type.isAnonymous;
            let last = lastBlock(cur, off);
            if (cur.to - off > fragEnd || cur.to - off + lookAhead > lookEnd || !(cur.tree && cx.block.takes(cur.tree)) ||
                group && !(last && NotLast.indexOf(last.type.id) < 0 && this.resumeAfter(cx, last.from, last.to) > -1)) {
                if (group && cur.firstChild())
                    continue;
                break;
            }
            let pos = toRelative(cur.from - off, cx.ranges);
            if (cur.to - off <= cx.ranges[cx.rangeI].to) { // Fits in current range
                cx.addReused(cur.tree, pos);
            }
            else {
                let dummy = new common.Tree(cx.parser.nodeSet.types[Type.Paragraph], [], [], 0, blockProps(cur.tree.prop(common.NodeProp.contextHash), 0));
                cx.reusePlaceholders.set(dummy, cur.tree);
                cx.addReused(dummy, pos);
                cx.block.lookedTo = Math.max(cx.block.lookedTo, cur.to - off + lookAhead);
            }
            if (last)
                taken.push(Object.assign(Object.assign({}, last), { count: cx.block.children.length }));
            for (;;) {
                if (cur.nextSibling())
                    continue scan;
                if (!cur.parent() || !cur.type.isAnonymous)
                    break scan;
            }
        }
        // Taken content must always end in a block, because incremental
        // parsing happens on block boundaries. Never stop directly
        // after an indented code block, since those can continue after
        // any number of blank lines.
        if (taken.length && NotLast.indexOf(taken[taken.length - 1].type.id) > -1)
            taken.pop();
        // The parse goes on at the line after the last block.
        for (let last; last = taken.pop();) {
            let lineEnd = this.resumeAfter(cx, last.from, last.to);
            if (lineEnd > -1) {
                end = lineEnd;
                blockI = last.count;
                break;
            }
        }
        while (cx.block.children.length > blockI) {
            cx.block.children.pop();
            cx.block.positions.pop();
        }
        return end - start;
    }
    // The end of the line on which a block ends, or -1 when the parse
    // cannot go on after that line without having read the block. That is
    // so when there is Markdown after the block (which a raw TeX block
    // allows), and in a list item when there is a blank line in the block,
    // since the item keeps whether a line after a blank line is indented.
    resumeAfter(cx, from, to) {
        let end = to;
        for (; end < this.input.length; end++) {
            let next = this.input.read(end, end + 1);
            if (next == "\n")
                break;
            if (!space(next.charCodeAt(0)))
                return -1;
        }
        let inItem = cx.stack.some(block => block.type == Type.ListItem);
        return inItem && /\n[ \t\r>]*(\n|$)/.test(this.input.read(from, end)) ? -1 : end;
    }
}
// The block that a node of the old tree is, or ends in when the node is a
// group of blocks. Null when the last node of the group is no block.
function lastBlock(node, off) {
    let { type, tree, from, to } = node;
    while (type.isAnonymous) {
        let i = tree ? tree.children.length - 1 : -1, child = i < 0 ? null : tree.children[i];
        if (!(child instanceof common.Tree))
            return null;
        from += tree.positions[i];
        to = from + child.length;
        type = child.type;
        tree = child;
    }
    return type.is("Block") ? { type, from: from - off, to: to - off } : null;
}
// Convert an input-stream-relative position to a
// Markdown-doc-relative position by subtracting the size of all input
// gaps before `abs`.
function toRelative(abs, ranges) {
    let pos = abs;
    for (let i = 1; i < ranges.length; i++) {
        let gapFrom = ranges[i - 1].to, gapTo = ranges[i].from;
        if (gapFrom < abs)
            pos -= gapTo - gapFrom;
    }
    return pos;
}
const markdownHighlighting = highlight.styleTags({
    "Blockquote/...": highlight.tags.quote,
    HorizontalRule: highlight.tags.contentSeparator,
    "SetextHeading1/...": highlight.tags.heading1,
    "SetextHeading2/...": highlight.tags.heading2,
    "ATXHeading/...": highlight.tags.heading,
    "Comment CommentBlock": highlight.tags.comment,
    Escape: highlight.tags.escape,
    Entity: highlight.tags.character,
    "Emphasis/...": highlight.tags.emphasis,
    "StrongEmphasis/...": highlight.tags.strong,
    "Link/... Image/...": highlight.tags.link,
    "OrderedList/... BulletList/...": highlight.tags.list,
    "BlockQuote/...": highlight.tags.quote,
    "InlineCode CodeText": highlight.tags.monospace,
    "URL Autolink": highlight.tags.url,
    "HeaderMark HardBreak QuoteMark ListMark LinkMark EmphasisMark CodeMark": highlight.tags.processingInstruction,
    "CodeInfo LinkLabel": highlight.tags.labelName,
    LinkTitle: highlight.tags.string,
    Paragraph: highlight.tags.content
});
/**
The default CommonMark parser.
*/
const parser = new MarkdownParser(new common.NodeSet(nodeTypes).extend(markdownHighlighting), Object.keys(DefaultBlockParsers).map(n => DefaultBlockParsers[n]), Object.keys(DefaultBlockParsers).map(n => DefaultLeafBlocks[n]), Object.keys(DefaultBlockParsers), DefaultEndLeaf, DefaultSkipMarkup, {}, Object.keys(DefaultInline).map(n => DefaultInline[n]), Object.keys(DefaultInline), [], false, false, [], []);

const StrikethroughDelim = { resolve: "Strikethrough", mark: "StrikethroughMark" };
/**
An extension that implements
[GFM-style](https://github.github.com/gfm/#strikethrough-extension-)
Strikethrough syntax using `~~` delimiters.
*/
const Strikethrough = {
    defineNodes: [{
            name: "Strikethrough",
            style: { "Strikethrough/...": highlight.tags.strikethrough }
        }, {
            name: "StrikethroughMark",
            style: highlight.tags.processingInstruction
        }],
    parseInline: [{
            name: "Strikethrough",
            parse(cx, next, pos) {
                if (next != 126 /* '~' */ || cx.char(pos + 1) != 126 || cx.char(pos + 2) == 126)
                    return -1;
                let before = cx.slice(pos - 1, pos), after = cx.slice(pos + 2, pos + 3);
                let sBefore = /\s|^$/.test(before), sAfter = /\s|^$/.test(after);
                let pBefore = Punctuation.test(before), pAfter = Punctuation.test(after);
                return cx.addDelimiter(StrikethroughDelim, pos, pos + 2, !sAfter && (!pAfter || sBefore || pBefore), !sBefore && (!pBefore || sAfter || pAfter));
            },
            after: "Emphasis"
        }]
};
// Parse a line as a table row and return the row count. When `elts`
// is given, push syntax elements for the content onto it.
function parseRow(cx, line, startI = 0, elts, offset = 0) {
    let count = 0, first = true, cellStart = -1, cellEnd = -1, esc = false;
    let parseCell = () => {
        elts.push(cx.elt("TableCell", offset + cellStart, offset + cellEnd, cx.parser.parseInline(line.slice(cellStart, cellEnd), offset + cellStart)));
    };
    for (let i = startI; i < line.length; i++) {
        let next = line.charCodeAt(i);
        if (next == 124 /* '|' */ && !esc) {
            if (!first || cellStart > -1)
                count++;
            first = false;
            if (elts) {
                if (cellStart > -1)
                    parseCell();
                elts.push(cx.elt("TableDelimiter", i + offset, i + offset + 1));
            }
            cellStart = cellEnd = -1;
        }
        else if (esc || next != 32 && next != 9) {
            if (cellStart < 0)
                cellStart = i;
            cellEnd = i + 1;
        }
        esc = !esc && next == 92;
    }
    if (cellStart > -1) {
        count++;
        if (elts)
            parseCell();
    }
    return count;
}
function hasPipe(str, start) {
    for (let i = start; i < str.length; i++) {
        let next = str.charCodeAt(i);
        if (next == 124 /* '|' */)
            return true;
        if (next == 92 /* '\\' */)
            i++;
    }
    return false;
}
const delimiterLine = /^[>\s]*\|?(\s*:?-+:?\s*\|)+(\s*:?-+:?\s*)?$/;
class TableParser {
    constructor() {
        // Null means we haven't seen the second line yet, false means this
        // isn't a table, and an array means this is a table and we've
        // parsed the given rows so far.
        this.rows = null;
    }
    nextLine(cx, line, leaf) {
        if (this.rows == null) { // Second line
            this.rows = false;
            let lineText;
            if ((line.next == 45 || line.next == 58 || line.next == 124 /* '-:|' */) &&
                delimiterLine.test(lineText = line.text.slice(line.pos))) {
                let firstRow = [], firstCount = parseRow(cx, leaf.content, 0, firstRow, leaf.start);
                if (firstCount == parseRow(cx, lineText, 0))
                    this.rows = [cx.elt("TableHeader", leaf.start, leaf.start + leaf.content.length, firstRow),
                        cx.elt("TableDelimiter", cx.lineStart + line.pos, cx.lineStart + line.text.length)];
            }
        }
        else if (this.rows) { // Line after the second
            let content = [];
            parseRow(cx, line.text, line.pos, content, cx.lineStart);
            this.rows.push(cx.elt("TableRow", cx.lineStart + line.pos, cx.lineStart + line.text.length, content));
        }
        return false;
    }
    finish(cx, leaf) {
        if (!this.rows)
            return false;
        cx.addLeafElement(leaf, cx.elt("Table", leaf.start, leaf.start + leaf.content.length, this.rows));
        return true;
    }
}
/**
This extension provides
[GFM-style](https://github.github.com/gfm/#tables-extension-)
tables, using syntax like this:

```
| head 1 | head 2 |
| ---    | ---    |
| cell 1 | cell 2 |
```
*/
const Table = {
    defineNodes: [
        { name: "Table", block: true },
        { name: "TableHeader", style: { "TableHeader/...": highlight.tags.heading } },
        "TableRow",
        { name: "TableCell", style: highlight.tags.content },
        { name: "TableDelimiter", style: highlight.tags.processingInstruction },
    ],
    parseBlock: [{
            name: "Table",
            leaf(_, leaf) { return hasPipe(leaf.content, 0) ? new TableParser : null; },
            endLeaf(cx, line, leaf) {
                if (leaf.parsers.some(p => p instanceof TableParser) || !hasPipe(line.text, line.basePos))
                    return false;
                let next = cx.peekLine();
                return delimiterLine.test(next) && parseRow(cx, line.text, line.basePos) == parseRow(cx, next, line.basePos);
            },
            before: "SetextHeading"
        }]
};
class TaskParser {
    nextLine() { return false; }
    finish(cx, leaf) {
        cx.addLeafElement(leaf, cx.elt("Task", leaf.start, leaf.start + leaf.content.length, [
            cx.elt("TaskMarker", leaf.start, leaf.start + 3),
            ...cx.parser.parseInline(leaf.content.slice(3), leaf.start + 3)
        ]));
        return true;
    }
}
/**
Extension providing
[GFM-style](https://github.github.com/gfm/#task-list-items-extension-)
task list items, where list items can be prefixed with `[ ]` or
`[x]` to add a checkbox.
*/
const TaskList = {
    defineNodes: [
        { name: "Task", block: true, style: highlight.tags.list },
        { name: "TaskMarker", style: highlight.tags.atom }
    ],
    parseBlock: [{
            name: "TaskList",
            leaf(cx, leaf) {
                return /^\[[ xX]\][ \t]/.test(leaf.content) && cx.parentType().name == "ListItem" ? new TaskParser : null;
            },
            after: "SetextHeading"
        }]
};
const autolinkRE = /(www\.)|(https?:\/\/)|([\w.+-]{1,100}@)|(mailto:|xmpp:)/gy;
const urlRE = /[\w-]+(\.[\w-]+)+(:\d+)?(\/[^\s<]*)?/gy;
const lastTwoDomainWords = /[\w-]+\.[\w-]+($|[/:])/;
const emailRE = /[\w.+-]+@[\w-]+(\.[\w.-]+)+/gy;
const xmppResourceRE = /\/[a-zA-Z\d@.]+/gy;
function count(str, from, to, ch) {
    let result = 0;
    for (let i = from; i < to; i++)
        if (str[i] == ch)
            result++;
    return result;
}
function autolinkURLEnd(text, from) {
    urlRE.lastIndex = from;
    let m = urlRE.exec(text);
    if (!m || lastTwoDomainWords.exec(m[0])[0].indexOf("_") > -1)
        return -1;
    let end = from + m[0].length;
    for (;;) {
        let last = text[end - 1], m;
        if (/[?!.,:*_~]/.test(last) ||
            last == ")" && count(text, from, end, ")") > count(text, from, end, "("))
            end--;
        else if (last == ";" && (m = /&(?:#\d+|#x[a-f\d]+|\w+);$/.exec(text.slice(from, end))))
            end = from + m.index;
        else
            break;
    }
    return end;
}
function autolinkEmailEnd(text, from) {
    emailRE.lastIndex = from;
    let m = emailRE.exec(text);
    if (!m)
        return -1;
    let last = m[0][m[0].length - 1];
    return last == "_" || last == "-" ? -1 : from + m[0].length - (last == "." ? 1 : 0);
}
/**
Extension that implements autolinking for
`www.`/`http://`/`https://`/`mailto:`/`xmpp:` URLs and email
addresses.
*/
const Autolink = {
    parseInline: [{
            name: "Autolink",
            parse(cx, next, absPos) {
                let pos = absPos - cx.offset;
                if (pos && /\w/.test(cx.text[pos - 1]))
                    return -1;
                autolinkRE.lastIndex = pos;
                let m = autolinkRE.exec(cx.text), end = -1;
                if (!m)
                    return -1;
                if (m[1] || m[2]) { // www., http://
                    end = autolinkURLEnd(cx.text, pos + m[0].length);
                    if (end > -1 && cx.hasOpenLink) {
                        let noBracket = /([^\[\]]|\[[^\]]*\])*/.exec(cx.text.slice(pos, end));
                        end = pos + noBracket[0].length;
                    }
                }
                else if (m[3]) { // email address
                    end = autolinkEmailEnd(cx.text, pos);
                }
                else { // mailto:/xmpp:
                    end = autolinkEmailEnd(cx.text, pos + m[0].length);
                    if (end > -1 && m[0] == "xmpp:") {
                        xmppResourceRE.lastIndex = end;
                        m = xmppResourceRE.exec(cx.text);
                        if (m)
                            end = m.index + m[0].length;
                    }
                }
                if (end < 0)
                    return -1;
                cx.addElement(cx.elt("URL", absPos, end + cx.offset));
                return end + cx.offset;
            }
        }]
};
/**
Extension bundle containing [`Table`](#Table),
[`TaskList`](#TaskList), [`Strikethrough`](#Strikethrough), and
[`Autolink`](#Autolink).
*/
const GFM = [Table, TaskList, Strikethrough, Autolink];
function parseSubSuper(ch, node, mark) {
    return (cx, next, pos) => {
        if (next != ch || cx.char(pos + 1) == ch)
            return -1;
        let elts = [cx.elt(mark, pos, pos + 1)];
        for (let i = pos + 1; i < cx.end; i++) {
            let next = cx.char(i);
            if (next == ch)
                return cx.addElement(cx.elt(node, pos, i + 1, elts.concat(cx.elt(mark, i, i + 1))));
            if (next == 92 /* '\\' */)
                elts.push(cx.elt("Escape", i, i++ + 2));
            if (space(next))
                break;
        }
        return -1;
    };
}
/**
Extension providing
[Pandoc-style](https://pandoc.org/MANUAL.html#superscripts-and-subscripts)
superscript using `^` markers.
*/
const Superscript = {
    defineNodes: [
        { name: "Superscript", style: highlight.tags.special(highlight.tags.content) },
        { name: "SuperscriptMark", style: highlight.tags.processingInstruction }
    ],
    parseInline: [{
            name: "Superscript",
            parse: parseSubSuper(94 /* '^' */, "Superscript", "SuperscriptMark")
        }]
};
/**
Extension providing
[Pandoc-style](https://pandoc.org/MANUAL.html#superscripts-and-subscripts)
subscript using `~` markers.
*/
const Subscript = {
    defineNodes: [
        { name: "Subscript", style: highlight.tags.special(highlight.tags.content) },
        { name: "SubscriptMark", style: highlight.tags.processingInstruction }
    ],
    parseInline: [{
            name: "Subscript",
            parse: parseSubSuper(126 /* '~' */, "Subscript", "SubscriptMark")
        }]
};
/**
Extension that parses two colons with only letters, underscores,
and numbers between them as `Emoji` nodes.
*/
const Emoji = {
    defineNodes: [{ name: "Emoji", style: highlight.tags.character }],
    parseInline: [{
            name: "Emoji",
            parse(cx, next, pos) {
                let match;
                if (next != 58 /* ':' */ || !(match = /^[a-zA-Z_0-9]+:/.exec(cx.slice(pos + 1, cx.end))))
                    return -1;
                return cx.addElement(cx.elt("Emoji", pos, pos + 1 + match[0].length));
            }
        }]
};

/**
 * Pandoc reference: Pandoc 3.10.2 commit
 * f2ee5dfee866aab007a33552acc6bc01810c6918,
 * src/Text/Pandoc/Readers/Markdown.hs `attributes`, `attribute`,
 * `identifierAttr`, `classAttr`, `keyValAttr`, and `specialAttr`
 * (starting at line 643 in that revision).
 */
function codePointAt(source, index) {
    if (index >= source.length) {
        return undefined;
    }
    const point = source.codePointAt(index);
    if (point === undefined) {
        return undefined;
    }
    const char = String.fromCodePoint(point);
    return { char, width: char.length };
}
function isLetter(char) {
    return /^\p{L}$/u.test(char);
}
function isAlphaNum(char) {
    return /^[\p{L}\p{N}]$/u.test(char);
}
function isIdentifierTail(char) {
    return isAlphaNum(char) || '-_:'.includes(char) || char === '.';
}
function isPandocEscapable(char) {
    // Pandoc's default markdown reader enables Ext_all_symbols_escapable:
    // any non-alphanumeric symbol except a physical line break may be escaped.
    return char !== '\n' && char !== '\r' && !isAlphaNum(char);
}
function scanIdentifier(source, start, firstMayBeNumber) {
    const first = codePointAt(source, start);
    if (first === undefined || !(firstMayBeNumber ? isAlphaNum(first.char) : isLetter(first.char))) {
        return undefined;
    }
    let index = start + first.width;
    while (true) {
        const next = codePointAt(source, index);
        if (next === undefined || !isIdentifierTail(next.char)) {
            return index;
        }
        index += next.width;
    }
}
/** Pandoc's `spnl`: horizontal space, optionally one line break, then horizontal space. */
function skipSpnl(source, start) {
    let index = start;
    while (source[index] === ' ' || source[index] === '\t') {
        index++;
    }
    if (source[index] === '\r' && source[index + 1] === '\n') {
        index += 2;
    }
    else if (source[index] === '\n' || source[index] === '\r') {
        index++;
    }
    while (source[index] === ' ' || source[index] === '\t') {
        index++;
    }
    return index;
}
function scanCharacterReference(source, start) {
    const match = /^&(?:#[0-9]+|#[xX][0-9A-Fa-f]+|[A-Za-z][A-Za-z0-9]+);/.exec(source.slice(start));
    if (match === null) {
        return undefined;
    }
    const decoded = entities.decodeHTMLStrict(match[0]);
    if (decoded === match[0]) {
        return undefined;
    }
    return { to: start + match[0].length, value: decoded };
}
function scanQuotedValue(source, start, quote) {
    let index = start + 1;
    let value = '';
    while (index < source.length) {
        const char = source[index];
        if (char === quote) {
            return { status: 'match', value: { to: index + 1, value } };
        }
        if (char === '\\') {
            if (index + 1 >= source.length) {
                return { status: 'incomplete' };
            }
            const escaped = codePointAt(source, index + 1);
            if (escaped === undefined) {
                return { status: 'incomplete' };
            }
            if (isPandocEscapable(escaped.char)) {
                value += escaped.char;
                index += 1 + escaped.width;
            }
            else {
                value += '\\';
                index++;
            }
            continue;
        }
        if (char === '&') {
            const reference = scanCharacterReference(source, index);
            if (reference !== undefined) {
                value += reference.value;
                index = reference.to;
                continue;
            }
        }
        if (char === '\n' || char === '\r') {
            const newlineWidth = char === '\r' && source[index + 1] === '\n' ? 2 : 1;
            const after = index + newlineWidth;
            let probe = after;
            while (source[probe] === ' ' || source[probe] === '\t') {
                probe++;
            }
            // Pandoc's litChar admits an endline but not a blankline inside a quoted value.
            if (source[probe] === '\n' || source[probe] === '\r') {
                return { status: 'no-match' };
            }
            value += ' ';
            index = after;
            continue;
        }
        const point = codePointAt(source, index);
        if (point === undefined) {
            return { status: 'incomplete' };
        }
        value += point.char;
        index += point.width;
    }
    return { status: 'incomplete' };
}
function scanUnquotedValue(source, start) {
    let index = start;
    let value = '';
    while (index < source.length) {
        const char = source[index];
        if (char === ' ' || char === '\t' || char === '\n' || char === '\r' || char === '}') {
            break;
        }
        if (char === '\\' && index + 1 < source.length) {
            const escaped = codePointAt(source, index + 1);
            if (escaped !== undefined && isPandocEscapable(escaped.char)) {
                value += escaped.char;
                index += 1 + escaped.width;
                continue;
            }
        }
        const point = codePointAt(source, index);
        if (point === undefined) {
            break;
        }
        value += point.char;
        index += point.width;
    }
    return { to: index, value };
}
function scanToken(source, start) {
    const first = source[start];
    if (first === undefined) {
        return { status: 'incomplete' };
    }
    if (first === '#') {
        const to = scanIdentifier(source, start + 1, true);
        return to === undefined
            ? { status: 'no-match' }
            : { status: 'match', value: { kind: 'id', from: start, to, value: source.slice(start + 1, to) } };
    }
    if (first === '.') {
        const to = scanIdentifier(source, start + 1, false);
        return to === undefined
            ? { status: 'no-match' }
            : { status: 'match', value: { kind: 'class', from: start, to, value: source.slice(start + 1, to) } };
    }
    if (first === '-') {
        return { status: 'match', value: { kind: 'special', from: start, to: start + 1, value: 'unnumbered' } };
    }
    const keyEnd = scanIdentifier(source, start, false);
    if (keyEnd === undefined || source[keyEnd] !== '=') {
        return { status: 'no-match' };
    }
    const valueStart = keyEnd + 1;
    const quote = source[valueStart];
    if (quote === '"' || quote === "'") {
        const quoted = scanQuotedValue(source, valueStart, quote);
        if (quoted.status === 'match') {
            return {
                status: 'match',
                value: {
                    kind: 'key-value',
                    from: start,
                    to: quoted.value.to,
                    key: source.slice(start, keyEnd),
                    value: quoted.value.value,
                },
            };
        }
        // Pandoc's keyValAttr wraps the quoted alternatives in `try`. When a
        // closing quote is absent, it rewinds and lets the unquoted-value branch
        // consume the leading quote as an ordinary character up to whitespace or
        // `}`. Do the same instead of declaring the whole attribute list
        // incomplete. Reference: Markdown.hs `keyValAttr`.
    }
    const unquoted = scanUnquotedValue(source, valueStart);
    return {
        status: 'match',
        value: {
            kind: 'key-value',
            from: start,
            to: unquoted.to,
            key: source.slice(start, keyEnd),
            value: unquoted.value,
        },
    };
}
/** Parse one braced Pandoc attribute list beginning exactly at `start`. */
function scanPandocAttributeList(source, start = 0) {
    if (source[start] !== '{') {
        return { status: 'no-match' };
    }
    let index = skipSpnl(source, start + 1);
    const tokens = [];
    while (true) {
        if (index >= source.length) {
            return { status: 'incomplete' };
        }
        if (source[index] === '}') {
            return { status: 'match', value: { from: start, to: index + 1, tokens } };
        }
        const token = scanToken(source, index);
        if (token.status !== 'match') {
            return token;
        }
        tokens.push(token.value);
        index = skipSpnl(source, token.value.to);
    }
}
/**
 * Parse a Pandoc fenced-div opening starting at offset zero. This mirrors
 * Pandoc's `divFenced`: colon fence, horizontal space, `attributes` or one bare
 * non-space class, horizontal space, optional trailing colons, then endline.
 */
function scanBareDivClass(source, start, markTo) {
    let index = start;
    const from = index;
    while (index < source.length && !/[ \t\r\n]/.test(source[index])) {
        index++;
    }
    if (index === from) {
        return index >= source.length ? { status: 'incomplete' } : { status: 'no-match' };
    }
    const bareClass = { from, to: index, value: source.slice(from, index) };
    while (source[index] === ' ' || source[index] === '\t') {
        index++;
    }
    while (source[index] === ':') {
        index++;
    }
    while (source[index] === ' ' || source[index] === '\t') {
        index++;
    }
    const headerEnd = index;
    if (index === source.length) {
        return {
            status: 'match',
            value: {
                markFrom: 0,
                markTo,
                bareClass,
                headerEnd,
                headerLineCount: source.slice(0, headerEnd).split(/\r?\n|\r/).length,
            },
        };
    }
    if (source[index] === '\r' && source[index + 1] === '\n') {
        index += 2;
    }
    else if (source[index] === '\n' || source[index] === '\r') {
        index++;
    }
    else {
        return { status: 'no-match' };
    }
    return {
        status: 'match',
        value: {
            markFrom: 0,
            markTo,
            bareClass,
            headerEnd,
            headerLineCount: source.slice(0, headerEnd).split(/\r?\n|\r/).length,
        },
    };
}
function scanPandocFencedDivOpening(source, final = true) {
    let index = 0;
    while (source[index] === ':') {
        index++;
    }
    if (index < 3) {
        return { status: 'no-match' };
    }
    const markTo = index;
    while (source[index] === ' ' || source[index] === '\t') {
        index++;
    }
    const attributeStart = index;
    if (source[index] !== '{') {
        return scanBareDivClass(source, attributeStart, markTo);
    }
    const scanned = scanPandocAttributeList(source, index);
    if (scanned.status === 'incomplete') {
        return final ? scanBareDivClass(source, attributeStart, markTo) : scanned;
    }
    if (scanned.status === 'no-match') {
        // Pandoc wraps `attributes` in `try` and then falls back to a bare class.
        return scanBareDivClass(source, attributeStart, markTo);
    }
    const attribute = scanned.value;
    index = attribute.to;
    while (source[index] === ' ' || source[index] === '\t') {
        index++;
    }
    while (source[index] === ':') {
        index++;
    }
    while (source[index] === ' ' || source[index] === '\t') {
        index++;
    }
    const headerEnd = index;
    if (index === source.length) {
        return {
            status: 'match',
            value: {
                markFrom: 0,
                markTo,
                attribute,
                headerEnd,
                headerLineCount: source.slice(0, headerEnd).split(/\r?\n|\r/).length,
            },
        };
    }
    if (source[index] === '\r' && source[index + 1] === '\n') {
        index += 2;
    }
    else if (source[index] === '\n' || source[index] === '\r') {
        index++;
    }
    else {
        return { status: 'no-match' };
    }
    return {
        status: 'match',
        value: {
            markFrom: 0,
            markTo,
            attribute,
            headerEnd,
            headerLineCount: source.slice(0, headerEnd).split(/\r?\n|\r/).length,
        },
    };
}

/**
 * Pandoc reference: Pandoc 3.10.2 commit
 * f2ee5dfee866aab007a33552acc6bc01810c6918,
 * src/Text/Pandoc/Readers/Markdown.hs `attributes` (line 643).
 */
/** Whether a displayed formula ends in front of the white space at this position. */
function followsDisplayMath(text, position) {
    let end = position;
    while (end > 0 && /\s/.test(text.charAt(end - 1))) {
        end--;
    }
    return text.endsWith('$$', end) || text.endsWith('\\]', end);
}
/** Parses Pandoc attribute lists (for example `{#id .class key="value"}`). */
const pandocAttributesParser = {
    name: 'pandoc-attributes',
    parse: (ctx, next, pos) => {
        if (next !== 123) { // 123 === '{'
            return -1;
        }
        const localFrom = pos - ctx.offset;
        const scanned = scanPandocAttributeList(ctx.text, localFrom);
        if (scanned.status !== 'match') {
            return -1;
        }
        const attr = scanned.value;
        const whitespaceBefore = /^\s*$/.test(ctx.slice(pos - 1, pos));
        const whitespaceAfter = /^\s*$/.test(ctx.text.slice(attr.to));
        // Pandoc attributes are either attached directly to a carrier or finish
        // the inline line. A free-standing brace group in running prose is text,
        // but pandoc-crossref reads one behind a displayed formula as its label.
        if (whitespaceBefore && !whitespaceAfter && !followsDisplayMath(ctx.text, localFrom)) {
            return -1;
        }
        const from = ctx.offset + attr.from;
        const to = ctx.offset + attr.to;
        return ctx.addElement(ctx.elt('PandocAttribute', from, to, [
            ctx.elt('PandocAttributeMark', from, from + 1),
            ctx.elt('PandocAttributeMark', to - 1, to),
        ]));
    },
};

/**
 * Pandoc citation grammar for the Lezer Markdown fork.
 *
 * Reference implementation: Pandoc 3.10.2, commit
 * f2ee5dfee866aab007a33552acc6bc01810c6918,
 * src/Text/Pandoc/Readers/Markdown.hs: cite, textualCite, normalCite,
 * citeList, citation, prefix, and suffix (starting at `cite`, line 2230 in
 * that revision). Behavioral acceptance is differential against Pandoc JSON.
 */
/**
 * The locatorLabels have been sourced from the CSL locale files. These are the
 * label strings that will trigger the parser to detect an explicit locator
 * label. The programmatic labels are the keys of this Record, and the labels
 * that users can use in various languages are the strings in the corresponding
 * arrays. As of now, only the French, German, and English locator labels have
 * been added to these lists of labels, since these are the three largest
 * communities of Zettlr. Going forward, adding more languages is straight-
 * forward; it just requires some time. But note that citeproc will
 * automatically use the correct language; i.e., using the label "pp." to denote
 * pages will correctly render "S." if using the German language for the output.
 *
 * @var {{ [key: string]: string[] }}}
 */
const locatorLabels = {
    book: ['Buch', 'Bücher', 'B.', 'book', 'books', 'bk.', 'bks.', 'livre', 'livres', 'liv.'],
    chapter: ['Kapitel', 'Kap.', 'chapter', 'chapters', 'c.', 'cc.', 'chap.', 'chaps.', 'chapitre', 'chapitres'],
    column: ['Spalte', 'Spalten', 'Sp.', 'column', 'columns', 'col.', 'cols', 'colonne', 'colonnes'],
    figure: ['Abbildung', 'Abbildungen', 'Abb.', 'figure', 'figures', 'fig.', 'figs'],
    folio: ['Blatt', 'Blätter', 'Fol.', 'folio', 'folios', 'fol.', 'fols', 'fᵒ', 'fᵒˢ'],
    issue: ['Nummer', 'Nummern', 'Nr.', 'number', 'numbers', 'no.', 'nos.', 'numéro', 'numéros', 'nᵒ', 'nᵒˢ'],
    line: ['Zeile', 'Zeilen', 'Z', 'line', 'lines', 'l.', 'll.', 'ligne', 'lignes'],
    note: ['Note', 'Noten', 'N.', 'note', 'notes', 'n.', 'nn.'],
    opus: ['Opus', 'Opera', 'op.', 'opus', 'opera', 'opp.'],
    page: ['Seite', 'Seiten', 'S.', 'page', 'pages', 'p.', 'pp.'],
    paragraph: ['Absatz', 'Absätze', 'Abs.', '¶', '¶¶', 'paragraph', 'paragraphs', 'para.', 'paras', 'paragraphe', 'paragraphes', 'paragr.'],
    part: ['Teil', 'Teile', 'part', 'parts', 'pt.', 'pts', 'partie', 'parties', 'part.'],
    section: ['Abschnitt', 'Abschnitte', 'Abschn.', '§', '§§', 'section', 'sections', 'sec.', 'secs', 'sect.'],
    'sub-verbo': ['sub verbo', 'sub verbis', 's.&#160;v.', 's.&#160;vv.', 's.v.', 's.vv.'],
    verse: ['Vers', 'Verse', 'V.', 'verse', 'verses', 'v.', 'vv.', 'verset', 'versets'],
    volume: ['Band', 'Bände', 'Bd.', 'Bde.', 'volume', 'volumes', 'vol.', 'vols.']
};
const sanitizedLocatorLabels = {};
let allValidLocatorLabels = new Set();
for (const key in locatorLabels) {
    // Normalize all labels to lowercase to handle small typos and convert to sets for quicker validation
    const setLabels = new Set(locatorLabels[key].map(e => e.toLowerCase()));
    sanitizedLocatorLabels[key] = setLabels;
    // Flatten all labels for quick validation
    allValidLocatorLabels = allValidLocatorLabels.union(setLabels);
}
// Determine the longest locator length (so that we know below how many
// characters we must extract from the inline context).
const maxLocatorLabelLength = Math.max(...allValidLocatorLabels.values().map(x => x.length));
/**
 * I strongly believe that Marijn's approach of using character codepoints
 * instead of the characters themselves has a good reason, so we are going to
 * stick to the intended usage of the parser. However, I am a human and need
 * some labels for the numbers. This map essentially maps a few relevant code
 * points to their key names.
 */
const CHAR = {
    TAB: 9,
    LF: 10,
    CR: 13,
    SPACE: 32,
    BRACE_OPEN: 40,
    ASTERISK: 42,
    COMMA: 44,
    HYPHEN: 45,
    DOT: 46,
    SEMICOLON: 59,
    AT: 64,
    BRACKET_OPEN: 91,
    BRACKET_CLOSE: 93,
    UNDERSCORE: 95,
    CURLY_OPEN: 123,
    CURLY_CLOSE: 125,
    TILDE: 126
};
// Character code points for upper/lower case roman numerals (CDILMVX).
const ROMAN_NUMERAL_CODES = [
    67, 68, 73, 76, 77, 86, 88, // Uppercase
    99, 100, 105, 108, 109, 118, 120 // Lowercase
];
const CANONICAL_ROMAN_NUMERAL = /^(?=[MDCLXVI]+$)M{0,3}(?:CM|CD|D?C{0,3})(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3})$/i;
// Pandoc keys admit single internal punctuation between Unicode alphanumerics.
// https://pandoc.org/MANUAL.html#citations
const BARE_CITATION_KEY = /^[\p{L}\p{N}_]+(?:[:.#$%&+?<>~\/-][\p{L}\p{N}_]+)*/u;
const bracketsOfContext = new WeakMap();
/**
 * Whether the bracket at `pos` closes before an `@`, or no `@` follows it at
 * all. No citation begins there. Up to the first `@`, the parser below only
 * counts brackets, so one pass over the text answers for all of them. Without
 * it, each bracket is read to its end, and one that does not close is read to
 * the end of the text: a formula `[0, 1)` or the source of a figure that lost
 * its `\begin` has many of them.
 */
function closesBeforeCitekey(ctx, pos) {
    let known = bracketsOfContext.get(ctx);
    if (known === undefined) {
        const closes = new Map();
        const openers = [];
        for (const { 0: bracket, index } of ctx.text.matchAll(/[[\]]/g)) {
            if (bracket === '[') {
                openers.push(ctx.offset + index);
            }
            else {
                const opener = openers.pop();
                if (opener !== undefined)
                    closes.set(opener, ctx.offset + index);
            }
        }
        known = { closes, at: { from: Infinity, pos: -1 } };
        bracketsOfContext.set(ctx, known);
    }
    const { from, pos: found } = known.at;
    if (pos < from || (found >= 0 && found < pos)) {
        const index = ctx.text.indexOf('@', pos - ctx.offset);
        known.at = { from: pos, pos: index < 0 ? -1 : ctx.offset + index };
    }
    const at = known.at.pos;
    if (at < 0)
        return true;
    const close = known.closes.get(pos);
    return close !== undefined && close < at;
}
const bracketFollowers = new WeakMap();
const parenthesizedFollowers = new WeakMap();
// Each nested opener starts with the same unquoted state as an independent
// lookahead. Cache its result while scanning, so incomplete followers do not
// make every later citation scan the paragraph suffix again.
function balancedFollower(ctx, pos, open, close, quoted, cache) {
    let matches = cache.get(ctx);
    if (matches === undefined) {
        matches = new Map();
        cache.set(ctx, matches);
    }
    const known = matches.get(pos);
    if (known !== undefined)
        return known;
    const openers = [];
    let quote = 0;
    for (let i = pos; i < ctx.end; i++) {
        const ch = ctx.char(i);
        if (ch === 92 /* \\ */) {
            i++;
            continue;
        }
        if (quoted) {
            if (quote !== 0) {
                if (ch === quote)
                    quote = 0;
                continue;
            }
            if (ch === 34 /* " */ || ch === 39 /* ' */) {
                quote = ch;
                continue;
            }
        }
        if (ch === open)
            openers.push(i);
        if (ch === close && openers.length > 0) {
            const opener = openers.pop();
            matches.set(opener, true);
            if (opener === pos)
                return true;
        }
    }
    for (const opener of openers)
        matches.set(opener, false);
    return false;
}
/**
 * Port the negative lookahead at the end of Pandoc `normalCite`:
 *
 *   notFollowedBy (try (void source) <|>
 *                  (Ext_bracketed_spans *> void attributes) <|>
 *                  void reference)
 *
 * A bracketed citation immediately followed by syntax that would make the
 * bracket group a link/reference/span is NOT a normal citation. Pandoc then
 * falls back to parsing the interior `@key` textually. This distinction is
 * observable in e.g. `[@a][label](url)`.
 */
function conflictsWithNormalCiteClose(ctx, pos) {
    const next = ctx.char(pos);
    if (next === CHAR.CURLY_OPEN) {
        return scanPandocAttributeList(ctx.text, pos - ctx.offset).status === 'match';
    }
    if (next === CHAR.BRACKET_OPEN) {
        if (ctx.char(pos + 1) === 94 /* ^ */)
            return false;
        // Pandoc `reference` uses balanced brackets. We only need existence here,
        // not its parsed inline payload.
        return balancedFollower(ctx, pos, CHAR.BRACKET_OPEN, CHAR.BRACKET_CLOSE, false, bracketFollowers);
    }
    if (next === 40 /* ( */) {
        // `source` is parenthesized and permits nested parenthesized URL chunks.
        // A balanced close is sufficient for the normal-citation exclusion; the
        // actual Link parser remains authoritative for the detailed destination.
        return balancedFollower(ctx, pos, 40, 41, true, parenthesizedFollowers);
    }
    return false;
}
/**
 * Checks whether the text starts with a complete Roman-numeral locator. The
 * token must end before another letter and every range component must be a
 * canonical Roman numeral. Without these boundaries, suffixes such as
 * "Lemma" and "Corollary" are split after their initial L or C.
 */
function startsWithRomanNumeralLocator(text) {
    var _a;
    const token = (_a = /^[CDILMVX]+(?:-[CDILMVX]+)*/i.exec(text)) === null || _a === void 0 ? void 0 : _a[0];
    if (token === undefined) {
        return false;
    }
    const followingCharacter = text[token.length];
    if (followingCharacter !== undefined && /[A-Za-z]/.test(followingCharacter)) {
        return false;
    }
    return token.split('-').every(part => CANONICAL_ROMAN_NUMERAL.test(part));
}
/**
 * Record of all valid citation node names.
 */
const NODES = {
    /**
     * The containing citation node
     */
    CITATION: 'Citation',
    /**
     * Any citation formatting character (brackets, etc.)
     */
    MARK: 'CitationMark',
    /**
     * Citation prefix
     */
    PREFIX: 'CitationPrefix',
    /**
     * "Suppress author"-flag.
     */
    AUTHORFLAG: 'CitationSuppressAuthorFlag',
    /**
     * The @-sign in front of the citekey
     */
    AT: 'CitationAtSign',
    /**
     * The citation key.
     */
    KEY: 'CitationCitekey',
    /**
     * The locator
     */
    LOCATOR: 'CitationLocator',
    /**
     * The citation suffix.
     */
    SUFFIX: 'CitationSuffix'
};
function parseCitationLocator(text) {
    for (const [label, names] of Object.entries(sanitizedLocatorLabels)) {
        for (const name of names) {
            if (text.toLowerCase().startsWith(name + ' ')) {
                return { locator: text.slice(name.length + 1), label: label };
            }
        }
    }
    return { locator: text };
}
/** Interpret Pandoc's suffix as CSL locator plus the remaining authored affix. */
function parseCitationSuffix(suffix) {
    var _a, _b;
    const authored = suffix.replace(/\u00a0/g, ' ');
    const text = authored.replace(/^,?\s*/, '');
    if (text === '')
        return {};
    const braced = /^\{([^}]*)\}/.exec(text);
    if (braced !== null) {
        return Object.assign(Object.assign({}, parseCitationLocator(braced[1])), { suffix: text.slice(braced[0].length) });
    }
    const parsed = parseCitationLocator(text);
    const locatorText = parsed.locator;
    if (locatorText === undefined)
        throw new Error('Citation locator text is unavailable');
    // The whole word with the number, as Pandoc's `pLocatorWordIntegrated`: "10A", "2.1(b)".
    const numeric = (_a = /^[0-9][\p{L}\p{N}()]*(?:[.\-–]+[\p{L}\p{N}()]+)*/u.exec(locatorText)) === null || _a === void 0 ? void 0 : _a[0];
    const roman = startsWithRomanNumeralLocator(locatorText) ? (_b = /^[CDILMVX]+(?:-[CDILMVX]+)*/i.exec(locatorText)) === null || _b === void 0 ? void 0 : _b[0] : undefined;
    const locator = numeric !== null && numeric !== void 0 ? numeric : roman;
    if (locator === undefined)
        return { suffix: authored };
    return { locator, label: parsed.label, suffix: locatorText.slice(locator.length) };
}
/**
 * Whether Pandoc records the end of a string at `pos`, which refuses a
 * textual citation there: `citeKey` runs `guard =<< notAfterString`.
 *
 * - `str` reads letters, numbers and each `.` that no `.` follows, then calls
 *   `updateLastStrPos`. So `user@example.com` and `2.@key` end a string, and
 *   `"@key"`, `pre-@key` and `a/@key` do not.
 * - The `smart` extension reads three dots as an ellipsis, which is no
 *   string. A run of k dots therefore ends a string iff k is no multiple
 *   of 3: `x...@key` is a citation, `x....@key` is not.
 * - `one`, `two` and `three` call `updateLastStrPos` after the closer of an
 *   emphasis, so `*x*@key` is no citation. A `*` without an opener before it
 *   is a symbol, and `x*@key` is a citation.
 * - A citation is no string, so a key directly after a key is a citation.
 *
 * Reference: Pandoc commit f2ee5dfee866aab007a33552acc6bc01810c6918,
 * Text.Pandoc.Parsing.Citations `citeKey`, Text.Pandoc.Readers.Markdown
 * `str`, `one`, `two`, `three`, `textualCite`.
 */
function endsString(ctx, pos) {
    const before = ctx.parts[ctx.parts.length - 1];
    const touches = before !== undefined && before !== null && before.to === pos;
    if (touches && !('side' in before) && before.type === ctx.parser.getNodeType(NODES.CITATION)) {
        return false;
    }
    const char = ctx.slice(pos - 1, pos);
    if (/[\p{L}\p{N}]/u.test(char)) {
        return true;
    }
    if (char === '.') {
        let dots = 1;
        while (pos - dots > ctx.offset && ctx.slice(pos - dots - 1, pos - dots) === '.') {
            dots++;
        }
        return dots % 3 !== 0;
    }
    if (!touches || !('side' in before)) {
        return false;
    }
    // An emphasis delimiter that can close (`Mark.Close`, 2) after one of its
    // own type that can open (`Mark.Open`, 1).
    if (before.type.resolve !== 'Emphasis' || (before.side & 2) === 0) {
        return false;
    }
    return ctx.parts.some(part => part !== null && part !== before && 'side' in part &&
        part.type === before.type && part.to <= before.from && (part.side & 1) !== 0);
}
// Here follows the actual parser
const citationParser = {
    name: 'citations',
    // This inline parser must be run before the Link parser, as
    // `[@citekey, p. 123]` will otherwise be detected as a link.
    before: 'Link',
    // NOTE: I discovered that elements MUST UNDER ALL CIRCUMSTANCES be inserted
    // SORTED. The library will omit any elements added whose from/to positions do
    // not match up with the rest of the elements. (This is especially important
    // for finishing the prefix below).
    parse: (ctx, next, pos) => {
        var _a, _b;
        // Any potentially valid citation starts with an opening bracket, an @, or
        // a hyphen.
        if (next !== CHAR.AT && next !== CHAR.BRACKET_OPEN && next !== CHAR.HYPHEN) {
            return -1;
        }
        // Pandoc's `normalCite` begins directly at `[` and imposes no condition on
        // the preceding character, so constructs such as `` `code`[@key] `` are
        // valid citations. A textual `@key` / `-@key` must not follow the end of
        // a string (`endsString`).
        if (next !== CHAR.BRACKET_OPEN && pos > ctx.offset && endsString(ctx, pos)) {
            return -1;
        }
        if (next === CHAR.BRACKET_OPEN && closesBeforeCitekey(ctx, pos)) {
            return -1;
        }
        // Quick additional check to save us some headaches, because if `next` is a
        // hyphen, it MUST be followed by an @ to be considered a valid citation.
        if (next === CHAR.HYPHEN && ctx.char(pos + 1) !== CHAR.AT) {
            return -1;
        }
        // Now we have two options: If the character was either an @ or a hyphen,
        // we are dealing with an inline-citation. Otherwise, we have a regular
        // in-text citation.
        // What we essentially do below is implement a basic character-parser that
        // collects the various elements of a citation in `parts`, and emits a full
        // citation at the end.
        // NOTE: Each citation has two named elements in a specific order: First a
        // citekey, second an optional locator. Anything before the citekey is by
        // definition the prefix, and anything after the locator (if present,
        // otherwise after the citekey) up until the next semicolon or end bracket
        // is by definition considered suffix.
        // We collect all (non-nesting) children in this array.
        const parts = [];
        // This is necessary, because even a citation with zero proper citekeys will
        // otherwise be detected as valid.
        let citekeysFound = 0;
        // We often need to ensure that we do not overrun the maximum inline context
        // length.
        const ctxEndPos = ctx.offset + ctx.text.length;
        // Preset the current position in our parsing
        let i = pos;
        // First, deal with regular in-text citations, as these are more complex.
        if (next === CHAR.BRACKET_OPEN) {
            // NOTE the increment. These are used in several parts to keep the code a
            // bit cleaner. I have avoided using `i++`, and instead used only `++i` to
            // signal that we are shifting the index.
            parts.push(ctx.elt(NODES.MARK, i, ++i));
            // Set up the state. We have to find two elements within each citation --
            // a citekey, and an optional locator. Prefix and suffix can be computed
            // from that. We ignore everything between citekey and locator.
            let citekeyStart = -1;
            let citekeyEnd = -1;
            let citekeyInBrackets = false;
            let locatorStart = -1;
            let locatorEnd = -1;
            let locatorInBrackets = false;
            // We need this to account for multiple citekeys. It allows us to properly
            // insert prefix-nodes in multi-citekey-citations.
            let citationPartStart = i;
            let closed = false;
            let nestedBrackets = 0;
            // Now go through the character stream and parse the citation parts.
            for ( /* i is at the correct position */; i < ctxEndPos; i++) {
                // NOTE NOTE: Since the individual parsing rules are slightly more
                // complex, I could not use a switch statement, nor an if-else branching
                // since both was less readable than I have wished for. So instead I
                // use individual if-branches that usually end in a `continue` or break.
                // Note that some of those branches do not, meaning they are essentially
                // 'fall-through.'
                // Iteration setup
                const prevCh = ctx.char(i - 1); // Might be Number.NaN
                const ch = ctx.char(i);
                const nextCh = ctx.char(i + 1); // Might be Number.NaN
                if (citekeyInBrackets && citekeyEnd < 0 && i > citekeyStart && ch !== CHAR.CURLY_CLOSE) {
                    if (/\s/u.test(String.fromCharCode(ch)))
                        return -1;
                    continue;
                }
                if (ch === CHAR.BRACKET_OPEN) {
                    nestedBrackets++;
                    continue;
                }
                if (ch === CHAR.BRACKET_CLOSE && nestedBrackets > 0) {
                    nestedBrackets--;
                    continue;
                }
                if (nestedBrackets > 0)
                    continue;
                if (ch === CHAR.SEMICOLON || ch === CHAR.BRACKET_CLOSE) {
                    // Regardless of whether another citation part starts or the entire
                    // citation is now finished, we must close any opened and unfinished
                    // nodes here.
                    if (citekeyStart < 0) {
                        // This happens with bracketed text that does not contain an @-sign.
                        // Up until here, those things will indeed be considered valid, but
                        // we have to explicitly return here to avoid any errors later on.
                        return -1;
                    }
                    else if (locatorStart > -1 && locatorEnd < 0) {
                        // Locator reaches until the end of the part
                        parts.push(ctx.elt(NODES.LOCATOR, locatorStart, i));
                    }
                    else if (locatorEnd > -1 && locatorEnd < i) {
                        // Locator has been finalized -> suffix.
                        parts.push(ctx.elt(NODES.SUFFIX, locatorInBrackets ? locatorEnd + 1 : locatorEnd, i));
                    }
                    else if (citekeyEnd < 0) {
                        // Non-bracketed citekey with no locator and no suffix.
                        parts.push(ctx.elt(NODES.KEY, citekeyStart, i));
                        citekeysFound++;
                    }
                    else if (citekeyEnd < i) {
                        // No locator, but there were characters after the citekey -> suffix
                        parts.push(ctx.elt(NODES.SUFFIX, citekeyEnd, i));
                    }
                }
                if (ch === CHAR.SEMICOLON) {
                    // Multiple citations are divided by semicolons, so afterwards a new
                    // citation part starts -> reset the state.
                    citekeyStart = -1;
                    citekeyEnd = -1;
                    citekeyInBrackets = false;
                    locatorStart = -1;
                    locatorEnd = -1;
                    locatorInBrackets = false;
                    citationPartStart = i + 1; // Next citation starts after the semicolon.
                    parts.push(ctx.elt(NODES.MARK, i, i + 1));
                    continue;
                }
                if (ch === CHAR.BRACKET_CLOSE) {
                    // End-condition -- marks the finish of the entire parsing.
                    parts.push(ctx.elt(NODES.MARK, i, ++i));
                    if (conflictsWithNormalCiteClose(ctx, i)) {
                        return -1;
                    }
                    closed = true;
                    break; // Stop iterating; citation is between pos and i.
                }
                if (citekeyStart < 0 && i === citationPartStart && [CHAR.SPACE, CHAR.LF, CHAR.CR, CHAR.TAB].includes(ch)) {
                    // Whitespace at the start of a citation part separates it from the
                    // preceding semicolon. It is part of the citation syntax, so it must
                    // not end up in the prefix of this part.
                    citationPartStart = i + 1;
                    continue;
                }
                if (ch === CHAR.HYPHEN && citekeyStart < 0 && nextCh === CHAR.AT) {
                    // Suppress-author-flag: Before citekey starts, must be followed by @
                    if (i > citationPartStart) {
                        // Add prefix node. Note that we have to add nodes in proper sorted
                        // order.
                        parts.push(ctx.elt(NODES.PREFIX, citationPartStart, i));
                    }
                    parts.push(ctx.elt(NODES.AUTHORFLAG, i, i + 1));
                    continue;
                }
                if (ch === CHAR.AT && citekeyStart < 0 && [CHAR.SPACE, CHAR.HYPHEN, CHAR.BRACKET_OPEN, CHAR.SEMICOLON].includes(prevCh)) {
                    // Start citekey (must be preceded by [, a space, a semicolon, or -)
                    if (i > citationPartStart && prevCh !== CHAR.HYPHEN) {
                        // Add prefix node. Note that we have to add nodes in proper sorted
                        // order.
                        parts.push(ctx.elt(NODES.PREFIX, citationPartStart, i));
                    }
                    parts.push(ctx.elt(NODES.AT, i, i + 1));
                    citekeyStart = i + 1; // Key excludes the '@'
                    if (ctx.char(citekeyStart) !== CHAR.CURLY_OPEN) {
                        const key = (_a = BARE_CITATION_KEY.exec(ctx.slice(citekeyStart, ctxEndPos))) === null || _a === void 0 ? void 0 : _a[0];
                        if (key === undefined)
                            return -1;
                        citekeyEnd = citekeyStart + key.length;
                        parts.push(ctx.elt(NODES.KEY, citekeyStart, citekeyEnd));
                        citekeysFound++;
                        i = citekeyEnd - 1;
                    }
                    continue;
                }
                if (citekeyStart > -1 && citekeyEnd < 0) {
                    // We are inside the citekey
                    if (i === citekeyStart && ch === CHAR.CURLY_OPEN) {
                        citekeyInBrackets = true; // Citekey is in brackets
                        parts.push(ctx.elt(NODES.MARK, i, i + 1));
                        citekeyStart++;
                    }
                    else if (citekeyInBrackets && ch === CHAR.CURLY_CLOSE) {
                        // Citekey is in brackets, and we found the closing bracket
                        if (i === citekeyStart)
                            return -1;
                        parts.push(ctx.elt(NODES.KEY, citekeyStart, i));
                        citekeysFound++;
                        parts.push(ctx.elt(NODES.MARK, i, i + 1));
                        citekeyEnd = i + 1;
                    }
                    // Else: still inside a citekey, so just swallow the character
                    continue;
                }
                // Now we're past the citekey. There's only a suffix and a locator
                // afterwards. If we find a locator, use it; if we don't, everything
                // else is suffix. NOTE: If there is a locator, anything between citekey
                // end and locator start is going to be ignored.
                if (citekeyEnd > -1 && locatorStart < 0 && ch === CHAR.CURLY_OPEN) {
                    // Locator is present; contained within curly brackets.
                    locatorStart = i + 1;
                    locatorInBrackets = true;
                    parts.push(ctx.elt(NODES.MARK, i, i + 1));
                    continue;
                }
                if (citekeyEnd > -1 && locatorStart < 0 && prevCh === CHAR.SPACE) {
                    // Check explicit locator labels first so labels like "liv." or "c."
                    // or "v." are never misparsed as implicit Roman numerals.
                    const slice = ctx.slice(i, i + maxLocatorLabelLength + 1);
                    const lclocIndex = slice.indexOf(' ');
                    const lcloc = slice.substring(0, lclocIndex).toLowerCase();
                    const explicitLabel = lclocIndex > 0 && allValidLocatorLabels.has(lcloc) ? lcloc : undefined;
                    // Implicit locators: digits or canonical Roman numerals
                    if (explicitLabel !== undefined || (ch >= 48 && ch <= 57) || startsWithRomanNumeralLocator(ctx.slice(i, ctxEndPos))) {
                        // First, check if there are only punctuation marks and spaces between
                        // the citekey end and the locator start. If not, we should not detect
                        // this as a locator.
                        if (/^[\s,\.:;+-]*$/.test(ctx.slice(citekeyEnd, i - 1))) {
                            locatorStart = i;
                            if (explicitLabel !== undefined) {
                                // Move i forward until after the space so that the implicit locator
                                // logic can take over. This way, regardless of how a locator starts,
                                // its end will be found the same way.
                                i += explicitLabel.length + 1;
                            }
                        }
                        continue;
                    }
                }
                if (locatorStart > -1 && locatorEnd < 0) {
                    // We are inside the locator
                    if (locatorInBrackets && ch === CHAR.CURLY_CLOSE) {
                        // Curly brackets locators are easy
                        locatorEnd = i;
                        // Bracketed locators can be empty ({}) -> in that case do not add
                        // it to the syntax tree.
                        if (locatorEnd > locatorStart) {
                            parts.push(ctx.elt(NODES.LOCATOR, locatorStart, locatorEnd));
                        }
                        parts.push(ctx.elt(NODES.MARK, i, i + 1));
                        continue;
                    }
                    else if (((ch < 48 || ch > 57) && !ROMAN_NUMERAL_CODES.includes(ch) && ch !== CHAR.HYPHEN && ch !== CHAR.DOT)) {
                        // Both implicit and explicit locators end if we no longer have
                        // valid (implicit) locator characters.
                        locatorEnd = i;
                        parts.push(ctx.elt(NODES.LOCATOR, locatorStart, locatorEnd));
                        continue;
                    }
                }
            }
            if (!closed) {
                return -1;
            }
            // Pandoc `normalCite` explicitly rejects a bracketed citation when the
            // closing `]` is immediately followed by link-source syntax, a bracketed
            // span attribute list, or a reference label. In that situation the
            // opening `[` remains literal and the inner `@key` is parsed by
            // `textualCite` instead. This is observable for constructs such as
            // `[@key][label](target)` and `[@key]{.class}`.
            //
            // Reference: Markdown.hs `normalCite`, lines 2302-2313 at the pinned
            // Pandoc commit.
            if (conflictsWithNormalCiteClose(ctx, i)) {
                return -1;
            }
        }
        else {
            // Inline-citation. That one is easier, albeit not without issues.
            // However, until the optional locator/suffix, we can essentially move
            // linearly through the character stream.
            if (next === CHAR.HYPHEN) {
                parts.push(ctx.elt(NODES.AUTHORFLAG, i, ++i));
            }
            // We know that the next character is an @
            parts.push(ctx.elt(NODES.AT, i, ++i));
            let citekeyStart = i;
            // Now we essentially just swallow every allowed character for the citekey.
            if (ctx.char(i) === CHAR.CURLY_OPEN) {
                citekeyStart++;
                parts.push(ctx.elt(NODES.MARK, i, ++i));
                while (i < ctxEndPos && ctx.char(i) !== CHAR.CURLY_CLOSE) {
                    if (/\s/u.test(String.fromCharCode(ctx.char(i))))
                        return -1;
                    i++;
                }
                if (ctx.char(i) !== CHAR.CURLY_CLOSE || i === citekeyStart) {
                    return -1; // Curly bracket didn't close
                }
                parts.push(ctx.elt(NODES.KEY, citekeyStart, i));
                citekeysFound++;
                parts.push(ctx.elt(NODES.MARK, i, ++i));
            }
            else {
                const key = (_b = BARE_CITATION_KEY.exec(ctx.slice(i, ctxEndPos))) === null || _b === void 0 ? void 0 : _b[0];
                if (key === undefined)
                    return -1;
                i += key.length;
                // Note that we need not check for whether i = ctxEndPos, since the
                // citation is allowed to be the last thing within the inline context.
                parts.push(ctx.elt(NODES.KEY, citekeyStart, i));
                citekeysFound++;
            }
            // At this point we are guaranteed to have a citekey. Next, check if there
            // is a locator/suffix bracket. Must be separated from the citekey by a
            // space, and must not start a new bracketed citation (e.g. `[@...]` or `[-@...]`).
            const hasBracket = i < ctxEndPos - 1 && ctx.char(i) === CHAR.SPACE && ctx.char(i + 1) === CHAR.BRACKET_OPEN;
            const isBracketedCitation = hasBracket && (ctx.char(i + 2) === CHAR.AT ||
                (ctx.char(i + 2) === CHAR.HYPHEN && ctx.char(i + 3) === CHAR.AT));
            if (hasBracket && !isBracketedCitation) {
                // Yes, there seems to be a locator bracket.
                // Remember the end of the citekey if the bracket turns out to not be
                // closed, so we can reset i and the citation element will be correct.
                const citekeyEnd = i;
                // In this branch, we only temporarliy collect all elements, since we do
                // not yet know if the bracket actually closes. If it doesn't, anything
                // until the citekey is still valid, but the rest must be thrown away.
                const temporaryParts = [];
                i++;
                temporaryParts.push(ctx.elt(NODES.MARK, i, ++i));
                let intextSuffixStart = i;
                // Does the remaining slice start with an explicit locator label?
                let locatorStart = -1;
                const slice = ctx.slice(i, i + maxLocatorLabelLength + 1);
                const lclocIndex = slice.indexOf(' ');
                const lcloc = slice.substring(0, lclocIndex).toLowerCase();
                // The label must be followed by a space, so `lclocIndex` must be greater than 0
                const explicitLabel = lclocIndex > 0 && allValidLocatorLabels.has(lcloc) ? lcloc : undefined;
                if (explicitLabel !== undefined) {
                    locatorStart = i;
                    // Move i forward until after the space so that the implicit locator
                    // logic can take over
                    i += explicitLabel.length + 1;
                }
                else if (((ctx.char(i) >= 48 && ctx.char(i) <= 57) || ROMAN_NUMERAL_CODES.includes(ctx.char(i)))) {
                    // Found a valid locator character -> begin implicit locator
                    locatorStart = i;
                }
                if (locatorStart > -1) {
                    // There was an implicit or explicit locator; so now we just have to
                    // move i forward until no more valid locator chars exist
                    while (i < ctxEndPos && ((ctx.char(i) >= 48 && ctx.char(i) <= 57) || ROMAN_NUMERAL_CODES.includes(ctx.char(i)) || ctx.char(i) === CHAR.HYPHEN || ctx.char(i) === CHAR.DOT)) {
                        i++;
                    }
                    temporaryParts.push(ctx.elt(NODES.LOCATOR, locatorStart, i));
                    intextSuffixStart = i;
                } // Else: No locator, so essentially everything is suffix.
                // Finally, we just have to find the closing bracket to complete the
                // inline suffix.
                let bracketDepth = 1;
                while (i < ctxEndPos) {
                    if (ctx.char(i) === CHAR.BRACKET_OPEN)
                        bracketDepth++;
                    if (ctx.char(i) === CHAR.BRACKET_CLOSE)
                        bracketDepth--;
                    if (bracketDepth === 0)
                        break;
                    i++;
                }
                if (ctx.char(i) === CHAR.BRACKET_CLOSE) {
                    // First, commit the temporary collected parts ...
                    parts.push(...temporaryParts);
                    // ... add the suffix (intextSuffixStart is sensitive to locator) ...
                    if (intextSuffixStart < i) {
                        parts.push(ctx.elt(NODES.SUFFIX, intextSuffixStart, i));
                    }
                    // ... and close off with the close marker
                    parts.push(ctx.elt(NODES.MARK, i, ++i));
                }
                else {
                    // Bracket did not actually close -> reset i
                    i = citekeyEnd;
                }
            } // else: No locator/suffix bracket, keep the found citekey.
        }
        // Essentially, this `if` branch requires that a valid citation must have
        // at least one part and at least one citekey. This is just a final sanity
        // check as otherwise bracketed text would be considered a citation. In
        // several parts of the code we assume that a citation MUST have at least
        // one citekey.
        if (parts.length > 0 && citekeysFound > 0) {
            if (next === CHAR.BRACKET_OPEN) {
                // Pandoc dispatches `[` as note <|> cite <|> bracketedSpan <|> ... .
                // Once `normalCite` succeeds, this authored bracket cannot later act
                // as the opener of an enclosing span in the Lezer delimiter stack.
                ctx.discardLinkCompanionDelimiters(pos, pos + 1);
            }
            // Final step: Compose the full citation element.
            return ctx.addElement(ctx.elt(NODES.CITATION, pos, i, parts));
        }
        else {
            return -1;
        }
    }
};

/**
 * Pandoc reference: Pandoc 3.10.2 commit
 * f2ee5dfee866aab007a33552acc6bc01810c6918,
 * src/Text/Pandoc/Readers/Markdown.hs `divFenced` (line 2169),
 * `divFenceEnd`, and `bracketedSpan` (line 1916).
 */
const pandocDivClosingRe = /^(?<mark>:{3,})\s*$/d;
const PandocSpanDelimiter = { consumeWithLink: true };
/**
 * Read only as many physical lines as the Pandoc attribute scanner asks for.
 * No BlockContext state moves until a complete, valid opening has been found.
 */
function scanDivOpening(ctx) {
    let source = '';
    for (const line of ctx.lookahead(ctx.parsedPos).lines()) {
        source += line.last ? line.text : `${line.text}\n`;
        const scanned = scanPandocFencedDivOpening(source, line.last);
        if (scanned.status !== 'incomplete') {
            return scanned.status === 'match' ? scanned.value : undefined;
        }
    }
    return undefined;
}
const pandocSpanParser = {
    name: 'pandoc-span',
    before: 'Link',
    parse: (ctx, next, pos) => {
        if (next === 91) { // 91 === '['
            // Keep a span-specific bracket stack. The fork's standard link resolver
            // consumes the companion delimiter at this exact source position when
            // this bracket becomes a real link, preventing nested links from leaving
            // stale span openers without invalidating an outer span opener.
            ctx.addDelimiter(PandocSpanDelimiter, pos, pos + 1, true, false);
            return -1;
        }
        if (next !== 93) { // 93 === ']'
            return -1;
        }
        const localAttrFrom = pos - ctx.offset + 1;
        const scanned = scanPandocAttributeList(ctx.text, localAttrFrom);
        if (scanned.status !== 'match') {
            return -1;
        }
        const opening = ctx.findOpeningDelimiter(PandocSpanDelimiter);
        if (opening === null) {
            return -1;
        }
        const delim = ctx.getDelimiterAt(opening);
        if (delim === null) {
            return -1;
        }
        const attrFrom = ctx.offset + scanned.value.from;
        const attrTo = ctx.offset + scanned.value.to;
        const attr = ctx.elt('PandocAttribute', attrFrom, attrTo, [
            ctx.elt('PandocAttributeMark', attrFrom, attrFrom + 1),
            ctx.elt('PandocAttributeMark', attrTo - 1, attrTo),
        ]);
        const innerElements = ctx.takeContent(opening);
        const openingMark = ctx.elt('PandocSpanMark', delim.from, delim.to);
        const closingMark = ctx.elt('PandocSpanMark', pos, pos + 1);
        return ctx.addElement(ctx.elt('PandocSpan', delim.from, attrTo, [openingMark, ...innerElements, closingMark, attr]));
    }
};
/**
 * Helper function to determine the number of parent PandocDivs
 */
function getNestingLevel(ctx) {
    let depth = 1;
    for (let n = ctx.depth - 1; n >= 0; n--) {
        if (ctx.parentType(n).is('PandocDiv')) {
            depth++;
        }
    }
    return depth;
}
const pandocDivParser = {
    name: 'pandoc-div',
    parse: (ctx, line) => {
        if (line.pos > 0 || !line.text.startsWith(':::')) {
            return false;
        }
        const opening = scanDivOpening(ctx);
        if (opening === undefined) {
            return false;
        }
        const openingLineStart = ctx.lineStart;
        const nestingValue = getNestingLevel(ctx) + 1;
        // The opening attribute list may span physical lines. It has already been
        // recognized without moving the block parser, so advancing now is a commit,
        // not speculative parsing.
        for (let lineNumber = 1; lineNumber < opening.headerLineCount; lineNumber++) {
            if (!ctx.nextLine()) {
                return false; // Defensive: a matched scan cannot normally reach this.
            }
        }
        // startComposite computes its start relative to the CURRENT physical line.
        // A negative offset is therefore exactly what preserves the original fence
        // position after a multiline opening header has been consumed.
        ctx.startComposite('PandocDiv', openingLineStart - ctx.lineStart, nestingValue);
        const absolute = (relative) => openingLineStart + relative;
        ctx.addElement(ctx.elt('PandocDivMark', absolute(opening.markFrom), absolute(opening.markTo)));
        if (opening.bareClass !== undefined) {
            ctx.addElement(ctx.elt('PandocDivInfo', absolute(opening.bareClass.from), absolute(opening.bareClass.to)));
        }
        if (opening.attribute !== undefined) {
            const from = absolute(opening.attribute.from);
            const to = absolute(opening.attribute.to);
            ctx.addElement(ctx.elt('PandocAttribute', from, to, [
                ctx.elt('PandocAttributeMark', from, from + 1),
                ctx.elt('PandocAttributeMark', to - 1, to),
            ]));
        }
        // Nothing after the completed opening syntax is body content. Move the
        // current physical line to its end; normal composite parsing resumes on the
        // following line.
        line.moveBase(line.text.length);
        return null;
    },
    endLeaf: (ctx, line, _leaf) => {
        // Pandoc's paragraph `endline` only tests `notFollowedByDivCloser` while
        // already inside a fenced div. At top level, and for nested div OPENERS,
        // `:::` is ordinary paragraph text unless a blank line ended the leaf.
        return endsPandocDiv(line.text) && ctx.parentType().name === 'PandocDiv';
    },
};
/** Whether a line closes a fenced div that it is in. */
function endsPandocDiv(line) {
    return pandocDivClosingRe.test(line);
}
// This function is used in the node [composite](https://github.com/lezer-parser/markdown?tab=readme-ov-file#user-content-nodespec.composite) method:
//
// If this is a composite block, this should hold a function that,
// at the start of a new line where that block is active, checks
// whether the composite block should continue (return value) and
// optionally adjusts the line's base position and registers nodes
// for any markers involved in the block's syntax.
function pandocDivComposite(ctx, line, value) {
    var _a;
    // Pandoc's `divFenced` asks for a closing fence only between parsed blocks.
    // A `:::` line inside fenced/indented code or another opaque child block is
    // therefore ordinary child-block content, not a div close. Lezer composite
    // continuation runs before the child block parser, so the base fork exposes
    // this explicit opaque-block signal to preserve Pandoc's ordering.
    if (ctx.inOpaqueBlock) {
        return true;
    }
    const match = pandocDivClosingRe.exec(line.text);
    if (!((_a = match === null || match === void 0 ? void 0 : match.indices) === null || _a === void 0 ? void 0 : _a.groups)) {
        return true;
    }
    // We only want to end the block if the nesting level, `value`,
    // matches the number of parent PandocDivs so that other parent
    // blocks are not ended early.
    if (value !== getNestingLevel(ctx)) {
        return true;
    }
    const [markFrom, markTo] = match.indices.groups.mark;
    const from = ctx.lineStart + markFrom;
    const to = ctx.lineStart + markTo;
    // Add the closing marker and move the line position
    // up so that we do not re-parse the text.
    line.addMarker(ctx.elt('PandocDivMark', from, to));
    line.moveBase(markTo);
    return false;
}

/**
 * Pandoc reference: Pandoc 3.10.2 commit
 * f2ee5dfee866aab007a33552acc6bc01810c6918,
 * src/Text/Pandoc/Readers/Markdown.hs `note` (line 2076) and
 * `inlineNote` (line 2100).
 */
const FootnoteDelimiter = {};
const validFootnoteRe = /^[^\s\^\[\]]+$/;
/** Pandoc `noteMarker`. */
const noteMarkerRe = /^\[\^[^\s\^\[\]]+\]/;
const noteLabelRe = /^\[\^[^\s\^\[\]]+\]:/;
/** The `value` of the block of a note whose text begins after the line of the label. */
const EMPTY_FIRST_LINE = 1;
function codeSpanEnd$2(text, from) {
    if (text[from] !== '`')
        return from;
    let width = 1;
    while (text[from + width] === '`')
        width++;
    const mark = '`'.repeat(width);
    const end = text.indexOf(mark, from + width);
    return end < 0 ? from : end + width;
}
function delimitedEnd(text, from, open, close) {
    if (!text.startsWith(open, from))
        return from;
    for (let cursor = from + open.length; cursor < text.length; cursor++) {
        if (text.startsWith(close, cursor))
            return cursor + close.length;
        if (text[cursor] === '\\')
            cursor++;
    }
    return from;
}
/**
 * Pandoc `inlineNote` uses `inBalancedBrackets inlines`, so brackets inside
 * code/math do not participate in note balancing. This scanner is lookahead
 * only: it must not mutate InlineContext until the whole note and its trailing
 * negative-lookahead condition are known to succeed.
 */
function inlineNoteClose(text, from) {
    if (!text.startsWith('^[', from))
        return -1;
    let depth = 1;
    for (let cursor = from + 2; cursor < text.length;) {
        if (text[cursor] === '\\') {
            const bracketMath = delimitedEnd(text, cursor, '\\[', '\\]');
            if (bracketMath !== cursor) {
                cursor = bracketMath;
                continue;
            }
            const parenMath = delimitedEnd(text, cursor, '\\(', '\\)');
            if (parenMath !== cursor) {
                cursor = parenMath;
                continue;
            }
            cursor += Math.min(2, text.length - cursor);
            continue;
        }
        const codeEnd = codeSpanEnd$2(text, cursor);
        if (codeEnd !== cursor) {
            cursor = codeEnd;
            continue;
        }
        const displayMath = delimitedEnd(text, cursor, '$$', '$$');
        if (displayMath !== cursor) {
            cursor = displayMath;
            continue;
        }
        const inlineMath = delimitedEnd(text, cursor, '$', '$');
        if (inlineMath !== cursor) {
            cursor = inlineMath;
            continue;
        }
        if (text[cursor] === '[')
            depth++;
        if (text[cursor] === ']') {
            depth--;
            if (depth === 0)
                return cursor;
        }
        cursor++;
    }
    return -1;
}
const footnoteParser = {
    name: 'footnotes',
    before: 'Link', // [^1] will otherwise be detected as a link
    parse(ctx, next, pos) {
        if (next !== 91 && next !== 94 && next !== 93) { // 91 === '[', 94 === '^', 93 === ']'
            return -1;
        }
        // Footnote Style: [^identifier]
        if (next === 91 && ctx.char(pos + 1) === 94) { // 91 === '[', 94 === '^'
            ctx.addDelimiter(FootnoteDelimiter, pos, pos + 2, true, false);
            // We return -1 here so that the link parser can add its delimiters
            // since [^invalid id](my url) is a valid link otherwise.
            return -1;
        }
        // Footnote Style: ^[inline]. Pandoc wraps the entire parser in `try`, so a
        // failure must leave both `^` and `[` untouched for later alternatives.
        if (next === 94 && ctx.char(pos + 1) === 91) {
            const localFrom = pos - ctx.offset;
            const close = inlineNoteClose(ctx.text, localFrom);
            if (close < 0)
                return -1;
            const after = close + 1;
            const following = ctx.text[after];
            const followedByAttributes = following === '{' &&
                scanPandocAttributeList(ctx.text, after).status === 'match';
            if (following === '(' || following === '[' || followedByAttributes)
                return -1;
            const contentFrom = localFrom + 2;
            const absoluteContentFrom = ctx.offset + contentFrom;
            const absoluteClose = ctx.offset + close;
            const children = ctx.parser.parseInline(ctx.text.slice(contentFrom, close), absoluteContentFrom);
            return ctx.addElement(ctx.elt('Footnote', pos, absoluteClose + 1, children));
        }
        let opening = null;
        if (next === 93) { // 93 === ']'
            opening = ctx.findOpeningDelimiter(FootnoteDelimiter);
        }
        if (opening === null) {
            return -1;
        }
        const delim = ctx.getDelimiterAt(opening);
        if (delim === null) {
            return -1;
        }
        // Finally, check if the identifier is valid
        if (!validFootnoteRe.test(ctx.slice(delim.to, pos))) {
            ctx.discardDelimiter(opening);
            return -1;
        }
        ctx.takeContent(opening);
        // `note` has higher Pandoc precedence than `bracketedSpan` and `link` for
        // `[^id]`. A successful note therefore owns the opening `[` outright.
        ctx.discardLinkCompanionDelimiters(delim.from, delim.from + 1);
        ctx.discardOpeningLinkDelimiter(delim.from, delim.from + 1);
        ctx.addDelimiter(FootnoteDelimiter, pos, pos + 1, false, true);
        return ctx.addElement(ctx.elt('Footnote', delim.from, pos + 1));
    }
};
const inNote = (ctx) => {
    for (let depth = ctx.depth - 1; depth > 0; depth--) {
        if (ctx.parentType(depth).name === 'FootnoteRef')
            return true;
    }
    return false;
};
/** Port of Pandoc `noteBlock`. */
const footnoteRefParser = {
    name: 'footnote-refs',
    before: 'IndentedCode',
    parse(ctx, line) {
        const label = line.indent < line.baseIndent + 4 ? noteLabelRe.exec(line.text.slice(line.pos)) : null;
        if (label === null)
            return false;
        const after = line.pos + label[0].length;
        const text = line.skipSpace(after);
        const isEmpty = text === line.text.length;
        ctx.startComposite('FootnoteRef', line.pos, isEmpty ? EMPTY_FIRST_LINE : 0);
        ctx.addElement(ctx.elt('FootnoteRefLabel', ctx.lineStart + line.pos, ctx.lineStart + after));
        // `optional indentSpaces`, and what is left does not make the text code.
        const indentation = line.countIndent(text, line.pos, line.indent) - line.countIndent(after, line.pos, line.indent);
        line.moveBase(isEmpty || indentation < 8 ? text : after + 4);
        return null;
    },
    // A paragraph goes on over the end of the blocks around it, but not over the next note.
    endLeaf(ctx, line, _leaf) {
        return noteMarkerRe.test(line.text.slice(line.pos)) && line.depth < ctx.depth && inNote(ctx);
    }
};
/**
 * Port of Pandoc `noteBlock`, `rawLines` and `rawLine`: a note goes on with each
 * line of text up to an empty one, and after it with indented lines.
 */
function footnoteComposite(ctx, line, value, block) {
    // `optional blankline >> … anyLine`: the line under the label is part of the note, whatever it is.
    const isFirst = value === EMPTY_FIRST_LINE && ctx.prevLineEnd() === block.end;
    if (line.next < 0) {
        block.pandocNeedsIndent = !isFirst;
        return true;
    }
    const isIndented = line.indent >= line.baseIndent + 4;
    const isNext = !isFirst && noteMarkerRe.test(line.text.slice(line.pos));
    if (!isIndented && (block.pandocNeedsIndent || isNext))
        return false;
    block.pandocNeedsIndent = false;
    if (isIndented)
        line.moveBaseColumn(line.baseIndent + 4);
    return true;
}

/**
 * Pandoc YAML metadata block grammar.
 *
 * Reference implementation: Pandoc 3.10.2 commit
 * f2ee5dfee866aab007a33552acc6bc01810c6918,
 * src/Text/Pandoc/Readers/Metadata.hs `yamlMetaBlock` (line 171) and
 * `stopLine`, called by Text/Pandoc/Readers/Markdown.hs `yamlMetaBlock'`
 * (line 310). The editor's YAML language mount is deliberately outside this
 * package; this module owns only Markdown syntax.
 */
/**
 * Pandoc `blankline` (`skipMany spaceChar >> newline`) after a fence: spaces
 * and tabs to the line end. Pandoc reads CRLF text as LF text, so a CR before
 * the line feed belongs to the line end.
 */
const FENCE_LINE_END = /^[ \t]*\r?$/u;
function isFenceLine(text, fence) {
    return text.startsWith(fence) && FENCE_LINE_END.test(text.slice(fence.length));
}
/** A whole line `---` or `...`, by the same rule as `isFenceLine`. */
const CLOSING_FENCE = /(?<![^\n])(?:---|\.\.\.)[ \t]*\r?(?![^\n])/gu;
function closingFenceFrom(text, from) {
    var _a, _b;
    const fence = new RegExp(CLOSING_FENCE);
    fence.lastIndex = from;
    return (_b = (_a = fence.exec(text)) === null || _a === void 0 ? void 0 : _a.index) !== null && _b !== void 0 ? _b : null;
}
const closingFenceNotes = new PieceNotes(text => closingFenceFrom(text, 0) !== null);
const closingFenceSearch = {
    scan: (text, from, depth) => {
        const end = closingFenceFrom(text, from);
        return end === null ? { depth } : { end };
    },
    pass: (key, text, depth) => closingFenceNotes.of(key, text) ? null : depth,
};
/**
 * Non-mutating port of Pandoc Metadata.hs `yamlMetaBlock` / `stopLine`.
 * Lezer cannot roll BlockContext back after `nextLine()`, so recognition must
 * be complete before the block parser advances at all.
 */
function frontmatterExtent(ctx, openingStart) {
    const ahead = ctx.lookahead(openingStart);
    const [opening, first] = ahead.lines();
    // Pandoc: `notFollowedBy blankline` immediately after the opener.
    if (!isFenceLine(opening.text, '---') || first === undefined || first.text.trim() === '') {
        return undefined;
    }
    const close = ahead.find(first.from - openingStart, closingFenceSearch);
    if (close === null)
        return undefined;
    const closeFrom = openingStart + close;
    const closeTo = closeFrom + ahead.lineFrom(close).length;
    const body = ahead.slice(first.from - openingStart, close);
    return {
        bodyFrom: first.from,
        // The body ends before the line end (LF or CRLF) of its last line.
        bodyTo: first.from + body.replace(/\r?\n$/u, '').length,
        closeFrom,
        closeTo,
    };
}
const frontmatterParser = {
    name: 'frontmatter',
    before: 'HorizontalRule',
    parse: (ctx, line) => {
        // Pandoc's YAML metadata block is a block parser, not a document-prologue
        // parser. It may occur after ordinary blocks as long as `---` starts the
        // current block.
        if (!isFenceLine(line.text, '---')) {
            return false;
        }
        const openingStart = ctx.lineStart + line.pos;
        const extent = frontmatterExtent(ctx, openingStart);
        if (extent === undefined) {
            return false;
        }
        while (ctx.parsedPos < extent.closeFrom) {
            if (!ctx.nextLine())
                return false;
        }
        const wrapperNode = ctx.elt('YAMLFrontmatter', openingStart, extent.closeTo, [
            ctx.elt('YAMLFrontmatterStart', openingStart, openingStart + 3),
            ctx.elt('CodeText', extent.bodyFrom, extent.bodyTo),
            ctx.elt('YAMLFrontmatterEnd', extent.closeFrom, extent.closeTo)
        ]);
        ctx.nextLine();
        ctx.addElement(wrapperNode);
        return true;
    }
};

/**
 * Pandoc reference: Pandoc 3.10.2 commit
 * f2ee5dfee866aab007a33552acc6bc01810c6918,
 * src/Text/Pandoc/Readers/Markdown.hs `source` (line 1853), `link`
 * (line 1907), `regLink`, and `referenceLink`.
 */
const PandocLinkDelimiter = {};
// Pandoc `source` permits an empty destination, so `[]()` is a real Link with
// an empty target rather than falling back to literal source.
const linkClosingRe = /^\]\((?<url>.*)\)/;
// Pandoc `linkTitle` is deliberately narrower than CommonMark's title syntax:
// only single- or double-quoted titles are accepted here. Parenthesized text
// belongs to `sourceURL` via `parenthesizedChars`, so `[x](foo (bar))` links to
// `foo (bar)` and has no title. See Markdown.hs `source` / `linkTitle`.
const linkTitleRe = /(?:^|[ \t\r\n]+)(?:"(?<double>(?:\\.|[^"])*)"|'(?<single>(?:\\.|[^'])*)')$/d;
const pandocLinkParser = {
    name: 'pandoc-link-parser',
    before: 'Link',
    parse: (ctx, next, pos) => {
        var _a, _b, _c, _d;
        if (next === 91) { // 91 === '['
            ctx.addDelimiter(PandocLinkDelimiter, pos, pos + 1, true, false);
            // Return -1 so that the default link parser can add delimiters
            return -1;
        }
        if (next === 33 && ctx.char(pos + 1) === 91) { // 33 === '!', 91 === '['
            ctx.addDelimiter(PandocLinkDelimiter, pos, pos + 2, true, false);
            // Return -1 so that the default link parser can add delimiters
            return -1;
        }
        if (next !== 93) { // 93 === ']'
            return -1;
        }
        // If there's no valid URL, return so the default parser can handle
        // the other link types.
        const match = linkClosingRe.exec(ctx.text.slice(pos - ctx.offset));
        if (!(match === null || match === void 0 ? void 0 : match.groups)) {
            return -1;
        }
        const opening = ctx.findOpeningDelimiter(PandocLinkDelimiter);
        if (opening === null) {
            return -1;
        }
        const delim = ctx.getDelimiterAt(opening);
        if (!delim) {
            return -1;
        }
        const isLink = delim.to - delim.from === 1;
        ctx.discardLinkCompanionDelimiters(delim.from, delim.to);
        let linkContents = ctx.takeContent(opening);
        ctx.addDelimiter(PandocLinkDelimiter, pos, pos + 1, false, true);
        // Remove nested links, which are invalid
        if (isLink) {
            const linkType = (_a = ctx.parser.nodeSet.types.find(node => node.is('Link'))) === null || _a === void 0 ? void 0 : _a.id;
            const urlType = (_b = ctx.parser.nodeSet.types.find(node => node.is('URL'))) === null || _b === void 0 ? void 0 : _b.id;
            linkContents = linkContents.filter(el => el.type !== linkType && el.type !== urlType);
        }
        // The url may contain additional parenthesis, so we need
        // to count the internal ones to track potential matching pairs
        // to find the external matching closing one.
        let depth = 0;
        let stop = 0;
        let url = match.groups.url;
        while (stop <= url.length) {
            const char = url.charAt(stop);
            // Found the closing parenthesis
            if (char === ')' && depth === 0) {
                break;
            }
            if (char === ')') {
                depth--;
            }
            if (char === '(') {
                depth++;
            }
            stop++;
        }
        url = url.substring(0, stop);
        let destination = url;
        const urlContents = [];
        const title = linkTitleRe.exec(destination);
        if ((_c = title === null || title === void 0 ? void 0 : title.indices) === null || _c === void 0 ? void 0 : _c.groups) {
            destination = url.substring(0, title.index);
            const linkTitleIndices = (_d = title.indices.groups.double) !== null && _d !== void 0 ? _d : title.indices.groups.single;
            if (linkTitleIndices === undefined) {
                return -1;
            }
            urlContents.push(ctx.elt('LinkTitle', pos + 2 + linkTitleIndices[0], pos + 2 + linkTitleIndices[1]));
        }
        urlContents.unshift(ctx.elt('URL', pos + 2, pos + 2 + destination.length));
        const openingUrlMark = ctx.elt('LinkMark', pos + 1, pos + 2);
        const closingUrlMark = ctx.elt('LinkMark', pos + 2 + url.length, pos + 3 + url.length);
        const openingMark = ctx.elt('LinkMark', delim.from, delim.to);
        const closingMark = ctx.elt('LinkMark', pos, pos + 1);
        // This child node structure mirrors the codemirror Link structure
        const children = [openingMark, ...linkContents, closingMark, openingUrlMark, ...urlContents, closingUrlMark];
        return ctx.addElement(ctx.elt(isLink ? 'Link' : 'Image', delim.from, pos + 3 + url.length, children));
    }
};

/**
 * Pandoc TeX-math grammar.
 *
 * Reference implementation: Pandoc 3.10.2 commit
 * f2ee5dfee866aab007a33552acc6bc01810c6918,
 * src/Text/Pandoc/Parsing/Math.hs `mathInlineWith`, `mathDisplayWith`,
 * `mathInline`, and `mathDisplay`; Markdown integration is
 * src/Text/Pandoc/Readers/Markdown.hs `math` (line 1669).
 *
 * The fork emits the existing Lezer CodeMark/CodeText containers so editor
 * consumers remain source-compatible. Recognition, however, follows Pandoc;
 * presentation/language mounting is not part of the grammar.
 */
function isSpaceChar(value) {
    return /\s/u.test(value);
}
function skipBalancedTextCommand(text, from) {
    if (!text.startsWith('\\text{', from))
        return from;
    let depth = 1;
    let cursor = from + 6;
    let escaped = false;
    while (cursor < text.length && depth > 0) {
        const ch = text[cursor];
        if (escaped) {
            escaped = false;
            cursor++;
            continue;
        }
        if (ch === '\\') {
            escaped = true;
            cursor++;
            continue;
        }
        if (ch === '{')
            depth++;
        if (ch === '}')
            depth--;
        cursor++;
    }
    return depth === 0 ? cursor : from;
}
function inlineMathEnd(text, from, open, close) {
    var _a, _b;
    const contentFrom = from + open.length;
    if (open === '$' && (contentFrom >= text.length || isSpaceChar(text[contentFrom])))
        return -1;
    let cursor = contentFrom;
    let sawContent = false;
    while (cursor < text.length) {
        if (text.startsWith(close, cursor)) {
            if (!sawContent)
                return -1;
            const before = (_a = text[cursor - 1]) !== null && _a !== void 0 ? _a : '';
            const after = (_b = text[cursor + close.length]) !== null && _b !== void 0 ? _b : '';
            // Pandoc's whitespace restriction is dollar-specific. In
            // `mathInlineWith`, the whitespace-content branch is
            // `many1 spaceChar <* notFollowedBy (char '$')`, so `$x $` is rejected,
            // but `\( x \)` is valid and `trimMath` removes the surrounding spaces.
            // `notFollowedBy digit` applies after either closing delimiter. The first
            // closing delimiter decides: `many1Till` has no later one to try.
            const dollarTrailingSpace = open === '$' && isSpaceChar(before);
            return dollarTrailingSpace || /[0-9]/u.test(after) ? -1 : cursor + close.length;
        }
        if (text[cursor] === '\\') {
            const afterText = skipBalancedTextCommand(text, cursor);
            if (afterText !== cursor) {
                sawContent = true;
                cursor = afterText;
                continue;
            }
            if (cursor + 1 < text.length) {
                sawContent = true;
                cursor += 2;
                continue;
            }
        }
        if (text[cursor] === '\n' && text[cursor + 1] === '\n')
            return -1;
        if (!isSpaceChar(text[cursor]))
            sawContent = true;
        cursor++;
    }
    return -1;
}
function displayMathEnd(text, from, open, close) {
    const contentFrom = from + open.length;
    let cursor = contentFrom;
    let sawContent = false;
    while (cursor < text.length) {
        if (text.startsWith(close, cursor)) {
            return sawContent ? cursor + close.length : -1;
        }
        if (text[cursor] === '\n' && text[cursor + 1] === '\n')
            return -1;
        sawContent = true;
        cursor++;
    }
    return -1;
}
function mathElement(ctx, from, to, openLength, closeLength) {
    const contentFrom = from + openLength;
    const contentTo = to - closeLength;
    return ctx.elt('InlineCode', from, to, [
        ctx.elt('CodeMark', from, contentFrom),
        ctx.elt('CodeText', contentFrom, contentTo),
        ctx.elt('CodeMark', contentTo, to),
    ]);
}
/**
 * The end of the TeX math that starts at a position of a text, or -1 if none
 * starts there. Pandoc tries `mathDisplay` before `mathInline`.
 */
function mathEndAt(text, from) {
    if (text.startsWith('$$', from))
        return displayMathEnd(text, from, '$$', '$$');
    if (text[from] === '$')
        return inlineMathEnd(text, from, '$', '$');
    if (text.startsWith('\\(', from))
        return inlineMathEnd(text, from, '\\(', '\\)');
    if (text.startsWith('\\[', from))
        return displayMathEnd(text, from, '\\[', '\\]');
    return -1;
}
const inlineMathParser = {
    name: 'pandoc-tex-math-dollars',
    before: 'Escape',
    parse: (ctx, next, pos) => {
        if (next !== 36)
            return -1;
        const relative = pos - ctx.offset;
        const localEnd = mathEndAt(ctx.text, relative);
        if (localEnd < 0)
            return -1;
        const width = ctx.text.startsWith('$$', relative) ? 2 : 1;
        return ctx.addElement(mathElement(ctx, pos, ctx.offset + localEnd, width, width));
    }
};
const singleBackslashMathParser = {
    name: 'pandoc-tex-math-single-backslash',
    before: 'Escape',
    parse: (ctx, next, pos) => {
        if (next !== 92)
            return -1;
        const relative = pos - ctx.offset;
        const localEnd = mathEndAt(ctx.text, relative);
        if (localEnd < 0)
            return -1;
        return ctx.addElement(mathElement(ctx, pos, ctx.offset + localEnd, 2, 2));
    }
};

/**
 * GENERATED FILE. Do not hand-edit.
 *
 * Source: Pandoc 3.10.2, commit f2ee5dfee866aab007a33552acc6bc01810c6918
 * Text/Pandoc/Readers/LaTeX.hs inlineCommands and its imported command maps.
 * Generator: scripts/generate-pandoc-parser-reference-data.mjs
 */
const PANDOC_INLINE_COMMAND_NAMES = new Set([
    "@",
    "AA",
    "AE",
    "Ac",
    "Acf",
    "Acfp",
    "Acl",
    "Aclp",
    "Acp",
    "Acrfull",
    "Acrlong",
    "Acrshort",
    "Acs",
    "Acsp",
    "Autocite",
    "Autocites",
    "Cite",
    "Cites",
    "Citeyear",
    "Citeyearpar",
    "Cref",
    "Footcite",
    "Footcites",
    "Footcitetext",
    "Footcitetexts",
    "G",
    "GLSdesc",
    "GLSdescplural",
    "Gls",
    "Glsdesc",
    "Glsdescplural",
    "Glspl",
    "H",
    "L",
    "LaTeX",
    "MakeLowercase",
    "MakeTextLowercase",
    "MakeTextUppercase",
    "MakeUppercase",
    "O",
    "OE",
    "P",
    "Parencite",
    "Parencites",
    "RN",
    "Rn",
    "S",
    "SI",
    "SIlist",
    "SIrange",
    "Smartcite",
    "Supercite",
    "Supercites",
    "TeX",
    "Textcite",
    "Textcites",
    "U",
    "Verb",
    "aa",
    "abstractname",
    "ac",
    "acf",
    "acfp",
    "acl",
    "aclp",
    "acp",
    "acrfull",
    "acrlong",
    "acrshort",
    "acs",
    "acsp",
    "addabbrvspace",
    "adddot",
    "adddotspace",
    "ae",
    "alert",
    "ang",
    "autocap",
    "autocite",
    "autocites",
    "autoref",
    "b",
    "backslash",
    "bar",
    "bf",
    "bfseries",
    "bibname",
    "bibstring",
    "bshyp",
    "c",
    "ccname",
    "chaptername",
    "cite",
    "citeal",
    "citealp",
    "citealt",
    "citeauthor",
    "citep",
    "cites",
    "citet",
    "citetext",
    "citeyear",
    "citeyearpar",
    "clearpage",
    "colonhyp",
    "colorbox",
    "contentsname",
    "copyright",
    "cref",
    "d",
    "dothyp",
    "dots",
    "dq",
    "em",
    "emph",
    "enclname",
    "enquote",
    "ensuremath",
    "eqref",
    "euro",
    "f",
    "faCheck",
    "faClose",
    "figurename",
    "flq",
    "flqq",
    "footcite",
    "footcites",
    "footcitetext",
    "footcitetexts",
    "footnote",
    "footnotemark",
    "footnotetext",
    "foreignlanguage",
    "foreignquote",
    "frq",
    "frqq",
    "fshyp",
    "glossaryname",
    "glq",
    "glqq",
    "gls",
    "glsdesc",
    "glsdescplural",
    "glspl",
    "grq",
    "grqq",
    "guillemetleft",
    "guillemetright",
    "guillemotleft",
    "guillemotright",
    "guilsinglleft",
    "guilsinglright",
    "h",
    "hbox",
    "headtoname",
    "hl",
    "href",
    "hspace",
    "hyp",
    "hyperlink",
    "hyperref",
    "hypertarget",
    "hyphen",
    "hyphenquote",
    "i",
    "ifdim",
    "iftoggle",
    "includegraphics",
    "includesvg",
    "index",
    "indexname",
    "input",
    "it",
    "itshape",
    "j",
    "k",
    "l",
    "label",
    "ldots",
    "lettrine",
    "listfigurename",
    "listtablename",
    "lowercase",
    "lq",
    "lstinline",
    "lstlistingname",
    "mbox",
    "mdots",
    "mintinline",
    "mkbibbold",
    "mkbibbrackets",
    "mkbibemph",
    "mkbibitalic",
    "mkbibparens",
    "mkbibquote",
    "newline",
    "newpage",
    "newtie",
    "newtoggle",
    "nhttfamily",
    "nocite",
    "nohyphens",
    "noindent",
    "nolinkurl",
    "num",
    "numlist",
    "numrange",
    "o",
    "oe",
    "pagebreak",
    "pagename",
    "pandocbounded",
    "parencite",
    "parencites",
    "partname",
    "passthrough",
    "pounds",
    "prefacename",
    "proofname",
    "ps",
    "qed",
    "qty",
    "qtylist",
    "qtyrange",
    "quotedblbase",
    "quotesinglbase",
    "r",
    "ref",
    "refname",
    "rm",
    "rq",
    "scshape",
    "seealsoname",
    "seename",
    "sep",
    "si",
    "sim",
    "sl",
    "slash",
    "slshape",
    "smartcite",
    "sout",
    "ss",
    "st",
    "supercite",
    "supercites",
    "t",
    "tablename",
    "texorpdfstring",
    "textafrikaans",
    "textalbanian",
    "textamharic",
    "textarabic",
    "textarmenian",
    "textasciicircum",
    "textasciitilde",
    "textassamese",
    "textasturian",
    "textbackslash",
    "textbaht",
    "textbasque",
    "textbengali",
    "textbf",
    "textbigcircle",
    "textblank",
    "textbreton",
    "textbrokenbar",
    "textbulgarian",
    "textbullet",
    "textcatalan",
    "textcentoldstyle",
    "textcircled",
    "textcite",
    "textcites",
    "textcolor",
    "textcoptic",
    "textcopyright",
    "textcroatian",
    "textczech",
    "textdagger",
    "textdanish",
    "textdegree",
    "textdivehi",
    "textdollar",
    "textdong",
    "textdutch",
    "textenglish",
    "textesperanto",
    "textestonian",
    "textethiopic",
    "textfarsi",
    "textfinnish",
    "textfrench",
    "textfriulan",
    "textgalician",
    "textgerman",
    "textgreater",
    "textgreek",
    "textgujarati",
    "texthebrew",
    "texthindi",
    "texticelandic",
    "textindonesian",
    "textinterlingua",
    "textirish",
    "textit",
    "textitalian",
    "textjapanese",
    "textkannada",
    "textkhmer",
    "textkorean",
    "textkurmanji",
    "textlao",
    "textlatin",
    "textlatvian",
    "textless",
    "textlira",
    "textlithuanian",
    "textlsorbian",
    "textmagyar",
    "textmalayalam",
    "textmarathi",
    "textmd",
    "textmongolian",
    "textmu",
    "textmusicalnote",
    "textnhtt",
    "textnko",
    "textnormal",
    "textnorsk",
    "textnynorsk",
    "textoccitan",
    "textogonekcentered",
    "textonehalf",
    "textonequarter",
    "textoriya",
    "textparagraph",
    "textpertenthousand",
    "textpeso",
    "textpiedmontese",
    "textpinyin",
    "textpolish",
    "textportuguese",
    "textpunjabi",
    "textquotedbl",
    "textquotedblleft",
    "textquotedblright",
    "textquoteleft",
    "textquoteright",
    "textquotesingle",
    "textregistered",
    "textrm",
    "textromanian",
    "textromansh",
    "textrussian",
    "textsamin",
    "textsanskrit",
    "textsc",
    "textscottish",
    "textsection",
    "textserbian",
    "textserbianc",
    "textsf",
    "textsl",
    "textslovak",
    "textslovenian",
    "textspanish",
    "textsterling",
    "textsubscript",
    "textsuperscript",
    "textswedish",
    "textsyriac",
    "texttamil",
    "texttelugu",
    "textthai",
    "textthreequarters",
    "textthreesuperior",
    "texttibetan",
    "texttt",
    "textturkish",
    "textturkmen",
    "texttwosuperior",
    "textukrainian",
    "textup",
    "texturdu",
    "textusorbian",
    "textvietnamese",
    "textwelsh",
    "textyen",
    "thanks",
    "today",
    "togglefalse",
    "toggletrue",
    "tt",
    "u",
    "ul",
    "uline",
    "underline",
    "unit",
    "uppercase",
    "url",
    "v",
    "vbox",
    "vdots",
    "verb",
    "vref",
    "vspace",
]);

/**
 * GENERATED FILE. Do not hand-edit.
 *
 * Source: Pandoc 3.10.2, commit f2ee5dfee866aab007a33552acc6bc01810c6918
 * Text/Pandoc/Readers/LaTeX.hs: blockCommands + treatAsBlock.
 * Generator: scripts/generate-pandoc-parser-reference-data.mjs
 */
const PANDOC_BLOCK_COMMAND_NAMES = new Set([
    "PackageError",
    "addbibresource",
    "addcontentsline",
    "address",
    "addtocontents",
    "addtocounter",
    "author",
    "bibliography",
    "bibliographystyle",
    "blockcquote",
    "blockquote",
    "caption",
    "centerline",
    "chapter",
    "clearpage",
    "closing",
    "colorbox",
    "date",
    "dedication",
    "documentclass",
    "endinput",
    "epigraph",
    "extratitle",
    "fancybreak",
    "foreignblockcquote",
    "foreignblockquote",
    "framesubtitle",
    "frametitle",
    "frontispiece",
    "graphicspath",
    "hrule",
    "hspace",
    "hyperdef",
    "hypertarget",
    "hyphenblockcquote",
    "hyphenblockquote",
    "iftoggle",
    "ignore",
    "include",
    "input",
    "inputminted",
    "item",
    "listoffigures",
    "listoftables",
    "lowertitleback",
    "lstinputlisting",
    "makeglossary",
    "makeindex",
    "maketitle",
    "markboth",
    "markleft",
    "markright",
    "minisec",
    "newpage",
    "newtheorem",
    "newtoggle",
    "opening",
    "pagebreak",
    "par",
    "paragraph",
    "parbox",
    "part",
    "pdfannot",
    "pdfstringdef",
    "pfbreak",
    "plainbreak",
    "plainfancybreak",
    "publishers",
    "raggedright",
    "rule",
    "section",
    "setdefaultlanguage",
    "setmainlanguage",
    "signature",
    "special",
    "strut",
    "subfile",
    "subject",
    "subparagraph",
    "subsection",
    "subsubsection",
    "subtitle",
    "textcolor",
    "theoremstyle",
    "title",
    "titleformat",
    "titlehead",
    "togglefalse",
    "toggletrue",
    "uppertitleback",
    "usepackage",
    "vspace",
    "write",
]);

/**
 * GENERATED FILE. Do not hand-edit.
 *
 * Source: Pandoc 3.10.2, commit f2ee5dfee866aab007a33552acc6bc01810c6918
 * Text/Pandoc/Readers/LaTeX.hs inlineCommands and imported parser maps.
 * Generator: scripts/generate-pandoc-parser-reference-data.mjs
 */
const PANDOC_INLINE_COMMAND_STRATEGIES = {
    "@": "zero",
    "aa": "zero",
    "AA": "zero",
    "abstractname": "zero",
    "ac": "braced",
    "Ac": "braced",
    "acf": "braced",
    "Acf": "braced",
    "acfp": "braced",
    "Acfp": "braced",
    "acl": "braced",
    "Acl": "braced",
    "aclp": "braced",
    "Aclp": "braced",
    "acp": "braced",
    "Acp": "braced",
    "acrfull": "braced",
    "Acrfull": "braced",
    "acrlong": "braced",
    "Acrlong": "braced",
    "acrshort": "braced",
    "Acrshort": "braced",
    "acs": "braced",
    "Acs": "braced",
    "acsp": "braced",
    "Acsp": "braced",
    "addabbrvspace": "zero",
    "adddot": "zero",
    "adddotspace": "zero",
    "ae": "zero",
    "AE": "zero",
    "alert": "skipopts-tok",
    "ang": "skipopts-braced",
    "autocap": "tok",
    "autocite": "citation-single",
    "Autocite": "citation-single",
    "autocite*": "citation-single",
    "Autocite*": "citation-single",
    "autocites": "citation-multi",
    "Autocites": "citation-multi",
    "autoref": "raw-command",
    "b": "optional-tok",
    "backslash": "zero",
    "bar": "zero",
    "bf": "inlines",
    "bfseries": "inlines",
    "bibname": "zero",
    "bibstring": "braced",
    "bshyp": "zero",
    "c": "optional-tok",
    "ccname": "zero",
    "chaptername": "zero",
    "cite": "citation-single",
    "Cite": "citation-single",
    "cite*": "citation-single",
    "Cite*": "citation-single",
    "citeal": "citation-single",
    "citealp": "citation-single",
    "citealp*": "citation-single",
    "citealt": "citation-single",
    "citealt*": "citation-single",
    "citeauthor": "citation-author",
    "citep": "citation-single",
    "citep*": "citation-single",
    "cites": "citation-multi",
    "Cites": "citation-multi",
    "citet": "citation-single",
    "citet*": "citation-single",
    "citetext": "citation-text",
    "citeyear": "citation-single",
    "Citeyear": "citation-single",
    "citeyearpar": "citation-single",
    "Citeyearpar": "citation-single",
    "clearpage": "raw-command",
    "colonhyp": "zero",
    "colorbox": "skipopts-braced-tok",
    "contentsname": "zero",
    "copyright": "zero",
    "cref": "raw-command",
    "Cref": "raw-command",
    "d": "optional-tok",
    "dothyp": "zero",
    "dots": "zero",
    "dq": "zero",
    "em": "inlines",
    "emph": "tok",
    "enclname": "zero",
    "enquote": "skipopts-tok",
    "enquote*": "skipopts-tok",
    "ensuremath": "braced",
    "eqref": "raw-command",
    "euro": "zero",
    "f": "optional-tok",
    "faCheck": "zero",
    "faClose": "zero",
    "figurename": "zero",
    "flq": "zero",
    "flqq": "zero",
    "footcite": "citation-single",
    "Footcite": "citation-single",
    "footcites": "citation-multi",
    "Footcites": "citation-multi",
    "footcitetext": "citation-single",
    "Footcitetext": "citation-single",
    "footcitetexts": "citation-multi",
    "Footcitetexts": "citation-multi",
    "footnote": "skipopts-group",
    "footnotemark": "optional-numeric-bracket",
    "footnotetext": "optional-numeric-bracket-group",
    "foreignlanguage": "braced-tok",
    "foreignquote": "braced-skipopts-tok",
    "foreignquote*": "braced-skipopts-tok",
    "frq": "zero",
    "frqq": "zero",
    "fshyp": "zero",
    "G": "optional-tok",
    "glossaryname": "zero",
    "glq": "zero",
    "glqq": "zero",
    "gls": "braced",
    "Gls": "braced",
    "glsdesc": "braced",
    "Glsdesc": "braced",
    "GLSdesc": "braced",
    "glsdescplural": "braced",
    "Glsdescplural": "braced",
    "GLSdescplural": "braced",
    "glspl": "braced",
    "Glspl": "braced",
    "grq": "zero",
    "grqq": "zero",
    "guillemetleft": "zero",
    "guillemetright": "zero",
    "guillemotleft": "zero",
    "guillemotright": "zero",
    "guilsinglleft": "zero",
    "guilsinglright": "zero",
    "h": "optional-tok",
    "H": "optional-tok",
    "hbox": "raw-command",
    "headtoname": "zero",
    "hl": "tok",
    "href": "braced-sp-tok",
    "hspace": "raw-command",
    "hyp": "zero",
    "hyperlink": "braced-tok",
    "hyperref": "hyperref",
    "hypertarget": "braced-tok",
    "hyphen": "zero",
    "hyphenquote": "braced-skipopts-tok",
    "hyphenquote*": "braced-skipopts-tok",
    "i": "zero",
    "ifdim": "until-fi",
    "iftoggle": "three-braced-inline",
    "includegraphics": "optional-bracket-braced",
    "includesvg": "optional-bracket-braced",
    "index": "raw-command",
    "indexname": "zero",
    "input": "rawopts-one-braced",
    "it": "inlines",
    "itshape": "inlines",
    "j": "zero",
    "k": "optional-tok",
    "l": "zero",
    "L": "zero",
    "label": "raw-command",
    "LaTeX": "zero",
    "ldots": "zero",
    "lettrine": "raw-command",
    "listfigurename": "zero",
    "listtablename": "zero",
    "lowercase": "tok",
    "lq": "zero",
    "lstinline": "optional-bracket-verbatim",
    "lstlistingname": "zero",
    "MakeLowercase": "tok",
    "MakeTextLowercase": "tok",
    "MakeTextUppercase": "tok",
    "MakeUppercase": "tok",
    "mbox": "raw-command",
    "mdots": "zero",
    "mintinline": "skipopts-braced-verbatim",
    "mkbibbold": "tok",
    "mkbibbrackets": "tok",
    "mkbibemph": "tok",
    "mkbibitalic": "tok",
    "mkbibparens": "tok",
    "mkbibquote": "tok",
    "newline": "zero",
    "newpage": "raw-command",
    "newtie": "optional-tok",
    "newtoggle": "braced",
    "nhttfamily": "tok",
    "nocite": "citation-single",
    "nohyphens": "tok",
    "noindent": "raw-command",
    "nolinkurl": "braced",
    "num": "skipopts-braced",
    "numlist": "skipopts-braced",
    "numrange": "si-range",
    "o": "zero",
    "O": "zero",
    "oe": "zero",
    "OE": "zero",
    "P": "zero",
    "pagebreak": "raw-command",
    "pagename": "zero",
    "pandocbounded": "tok",
    "parencite": "citation-single",
    "Parencite": "citation-single",
    "parencite*": "citation-single",
    "Parencite*": "citation-single",
    "parencites": "citation-multi",
    "Parencites": "citation-multi",
    "partname": "zero",
    "passthrough": "tok",
    "pounds": "zero",
    "prefacename": "zero",
    "proofname": "zero",
    "ps": "zero",
    "qed": "zero",
    "qty": "si-value-unit",
    "qtylist": "si-list-unit",
    "qtyrange": "si-range-unit",
    "quotedblbase": "zero",
    "quotesinglbase": "zero",
    "r": "optional-tok",
    "ref": "raw-command",
    "refname": "zero",
    "rm": "inlines",
    "Rn": "roman",
    "RN": "roman",
    "rq": "zero",
    "S": "zero",
    "scshape": "inlines",
    "seealsoname": "zero",
    "seename": "zero",
    "sep": "zero",
    "si": "si-unit",
    "SI": "si-value-unit",
    "SIlist": "si-list-unit",
    "sim": "zero",
    "SIrange": "si-range-unit",
    "sl": "inlines",
    "slash": "zero",
    "slshape": "inlines",
    "smartcite": "citation-single",
    "Smartcite": "citation-single",
    "sout": "tok",
    "ss": "zero",
    "st": "tok",
    "supercite": "citation-single",
    "Supercite": "citation-single",
    "supercites": "citation-multi",
    "Supercites": "citation-multi",
    "t": "optional-tok",
    "tablename": "zero",
    "TeX": "zero",
    "texorpdfstring": "two-tok",
    "textafrikaans": "optional-rawopt-tok",
    "textalbanian": "optional-rawopt-tok",
    "textamharic": "optional-rawopt-tok",
    "textarabic": "optional-rawopt-tok",
    "textarmenian": "optional-rawopt-tok",
    "textasciicircum": "zero",
    "textasciitilde": "zero",
    "textassamese": "optional-rawopt-tok",
    "textasturian": "optional-rawopt-tok",
    "textbackslash": "zero",
    "textbaht": "zero",
    "textbasque": "optional-rawopt-tok",
    "textbengali": "optional-rawopt-tok",
    "textbf": "tok",
    "textbigcircle": "zero",
    "textblank": "zero",
    "textbreton": "optional-rawopt-tok",
    "textbrokenbar": "zero",
    "textbulgarian": "optional-rawopt-tok",
    "textbullet": "zero",
    "textcatalan": "optional-rawopt-tok",
    "textcentoldstyle": "zero",
    "textcircled": "optional-tok",
    "textcite": "citation-single",
    "Textcite": "citation-single",
    "textcites": "citation-multi",
    "Textcites": "citation-multi",
    "textcolor": "skipopts-braced-tok",
    "textcoptic": "optional-rawopt-tok",
    "textcopyright": "zero",
    "textcroatian": "optional-rawopt-tok",
    "textczech": "optional-rawopt-tok",
    "textdagger": "zero",
    "textdanish": "optional-rawopt-tok",
    "textdegree": "zero",
    "textdivehi": "optional-rawopt-tok",
    "textdollar": "zero",
    "textdong": "zero",
    "textdutch": "optional-rawopt-tok",
    "textenglish": "optional-rawopt-tok",
    "textesperanto": "optional-rawopt-tok",
    "textestonian": "optional-rawopt-tok",
    "textethiopic": "optional-rawopt-tok",
    "textfarsi": "optional-rawopt-tok",
    "textfinnish": "optional-rawopt-tok",
    "textfrench": "optional-rawopt-tok",
    "textfriulan": "optional-rawopt-tok",
    "textgalician": "optional-rawopt-tok",
    "textgerman": "optional-rawopt-tok",
    "textgreater": "zero",
    "textgreek": "optional-rawopt-tok",
    "textgujarati": "optional-rawopt-tok",
    "texthebrew": "optional-rawopt-tok",
    "texthindi": "optional-rawopt-tok",
    "texticelandic": "optional-rawopt-tok",
    "textindonesian": "optional-rawopt-tok",
    "textinterlingua": "optional-rawopt-tok",
    "textirish": "optional-rawopt-tok",
    "textit": "tok",
    "textitalian": "optional-rawopt-tok",
    "textjapanese": "optional-rawopt-tok",
    "textkannada": "optional-rawopt-tok",
    "textkhmer": "optional-rawopt-tok",
    "textkorean": "optional-rawopt-tok",
    "textkurmanji": "optional-rawopt-tok",
    "textlao": "optional-rawopt-tok",
    "textlatin": "optional-rawopt-tok",
    "textlatvian": "optional-rawopt-tok",
    "textless": "zero",
    "textlira": "zero",
    "textlithuanian": "optional-rawopt-tok",
    "textlsorbian": "optional-rawopt-tok",
    "textmagyar": "optional-rawopt-tok",
    "textmalayalam": "optional-rawopt-tok",
    "textmarathi": "optional-rawopt-tok",
    "textmd": "tok",
    "textmongolian": "optional-rawopt-tok",
    "textmu": "zero",
    "textmusicalnote": "zero",
    "textnhtt": "tok",
    "textnko": "optional-rawopt-tok",
    "textnormal": "tok",
    "textnorsk": "optional-rawopt-tok",
    "textnynorsk": "optional-rawopt-tok",
    "textoccitan": "optional-rawopt-tok",
    "textogonekcentered": "optional-tok",
    "textonehalf": "zero",
    "textonequarter": "zero",
    "textoriya": "optional-rawopt-tok",
    "textparagraph": "zero",
    "textpertenthousand": "zero",
    "textpeso": "zero",
    "textpiedmontese": "optional-rawopt-tok",
    "textpinyin": "optional-rawopt-tok",
    "textpolish": "optional-rawopt-tok",
    "textportuguese": "optional-rawopt-tok",
    "textpunjabi": "optional-rawopt-tok",
    "textquotedbl": "zero",
    "textquotedblleft": "zero",
    "textquotedblright": "zero",
    "textquoteleft": "zero",
    "textquoteright": "zero",
    "textquotesingle": "zero",
    "textregistered": "zero",
    "textrm": "tok",
    "textromanian": "optional-rawopt-tok",
    "textromansh": "optional-rawopt-tok",
    "textrussian": "optional-rawopt-tok",
    "textsamin": "optional-rawopt-tok",
    "textsanskrit": "optional-rawopt-tok",
    "textsc": "tok",
    "textscottish": "optional-rawopt-tok",
    "textsection": "zero",
    "textserbian": "optional-rawopt-tok",
    "textserbianc": "optional-rawopt-tok",
    "textsf": "tok",
    "textsl": "tok",
    "textslovak": "optional-rawopt-tok",
    "textslovenian": "optional-rawopt-tok",
    "textspanish": "optional-rawopt-tok",
    "textsterling": "zero",
    "textsubscript": "tok",
    "textsuperscript": "tok",
    "textswedish": "optional-rawopt-tok",
    "textsyriac": "optional-rawopt-tok",
    "texttamil": "optional-rawopt-tok",
    "texttelugu": "optional-rawopt-tok",
    "textthai": "optional-rawopt-tok",
    "textthreequarters": "zero",
    "textthreesuperior": "zero",
    "texttibetan": "optional-rawopt-tok",
    "texttt": "tok",
    "textturkish": "optional-rawopt-tok",
    "textturkmen": "optional-rawopt-tok",
    "texttwosuperior": "zero",
    "textukrainian": "optional-rawopt-tok",
    "textup": "tok",
    "texturdu": "optional-rawopt-tok",
    "textusorbian": "optional-rawopt-tok",
    "textvietnamese": "optional-rawopt-tok",
    "textwelsh": "optional-rawopt-tok",
    "textyen": "zero",
    "thanks": "skipopts-group",
    "today": "zero",
    "togglefalse": "braced",
    "toggletrue": "braced",
    "tt": "inlines",
    "u": "optional-tok",
    "U": "optional-tok",
    "ul": "tok",
    "uline": "tok",
    "underline": "tok",
    "unit": "si-unit",
    "uppercase": "tok",
    "url": "braced",
    "v": "optional-tok",
    "vbox": "raw-command",
    "vdots": "zero",
    "verb": "verbatim",
    "Verb": "verbatim",
    "vref": "raw-command",
    "vspace": "raw-command",
};

/**
 * Pandoc reference: Pandoc 3.10.2 commit
 * f2ee5dfee866aab007a33552acc6bc01810c6918,
 * src/Text/Pandoc/Readers/LaTeX.hs `rawLaTeXBlock` (line 153),
 * `rawLaTeXInline` (line 196), `blockCommands`, and `treatAsBlock`;
 * Markdown integration is src/Text/Pandoc/Readers/Markdown.hs
 * `rawLaTeXInline'` (line 2113) under Ext_raw_tex.
 */
/**
 * Pure recognition of Pandoc-style raw LaTeX environment blocks.
 *
 * This module deliberately knows nothing about CodeMirror. The editor parser,
 * custom Markdown AST, linting, and renderer adapters all use the same rules so
 * structural recognition cannot drift between surfaces.
 *
 * The rules of a block read a `LineSource`: a character or a line at a time.
 * The block parser gives them the document from the block on, which is read
 * only as far as a rule asks; the other callers give them a string.
 */
/**
 * Environments consumed by Pandoc's LaTeX `inlineEnvironment` parser. When
 * raw TeX is enabled in the Markdown reader these become RawInline(tex), not
 * RawBlock and not Math.
 *
 * Reference: Pandoc 3.10.2 commit f2ee5dfee866aab007a33552acc6bc01810c6918,
 * Text/Pandoc/Readers/LaTeX/Math.hs `inlineEnvironments` (lines 97-123),
 * reached from Text/Pandoc/Readers/LaTeX.hs `inline` / `rawLaTeXInline`.
 */
const PANDOC_INLINE_ENVIRONMENTS = new Set([
    "displaymath", "math",
    "equation", "equation*", "gather", "gather*", "multline", "multline*",
    "eqnarray", "eqnarray*", "align", "align*", "alignat", "alignat*",
    "flalign", "flalign*", "dmath", "dmath*", "dgroup", "dgroup*",
    "darray", "darray*", "subequations",
]);
const ENVIRONMENT_OPEN_RE = /^\\begin\{([A-Za-z@]+\*?)\}/u;
const CONTROL_SEQUENCE_RE = /^\\([A-Za-z@]+)(\*)?/u;
const RAW_INLINE_CONTROL_WORD_RE = /^\\([\p{L}][\p{L}@]*)(\*)?/u;
const NEW_COMMAND_DEFINITIONS = new Set([
    "newcommand",
    "renewcommand",
    "providecommand",
    "DeclareMathOperator",
    "DeclareRobustCommand",
]);
const NEW_ENVIRONMENT_DEFINITIONS = new Set([
    "newenvironment",
    "renewenvironment",
    "provideenvironment",
]);
const DEF_COMMANDS = new Set(["def", "gdef", "edef", "xdef"]);
const RAW_DEFINITION_COMMANDS = new Set([
    ...NEW_COMMAND_DEFINITIONS,
    ...NEW_ENVIRONMENT_DEFINITIONS,
    ...DEF_COMMANDS,
    "let",
    "newif",
    "global",
]);
function latexEnvironmentAtStart(text) {
    var _a;
    const match = ENVIRONMENT_OPEN_RE.exec(text);
    return (_a = match === null || match === void 0 ? void 0 : match[1]) !== null && _a !== void 0 ? _a : null;
}
function rawLatexEnvironmentAtStart(text) {
    const environment = latexEnvironmentAtStart(text);
    return environment === null || PANDOC_INLINE_ENVIRONMENTS.has(environment)
        ? null
        : environment;
}
function rawLatexBlockStartsAt(text) {
    if (rawLatexEnvironmentAtStart(text) !== null) {
        return true;
    }
    const command = CONTROL_SEQUENCE_RE.exec(text);
    if (command !== null &&
        (PANDOC_BLOCK_COMMAND_NAMES.has(command[1]) || RAW_DEFINITION_COMMANDS.has(command[1]))) {
        return true;
    }
    return genericRawMaybeBlockEnd(stringSource(text), 0) !== null;
}
function skipHorizontalSpace$1(source, from) {
    let cursor = from;
    while (source.charAt(cursor) === " " || source.charAt(cursor) === "\t") {
        cursor++;
    }
    return cursor;
}
function skipWhitespace(source, from) {
    let cursor = from;
    while (/\s/u.test(source.charAt(cursor))) {
        cursor++;
    }
    return cursor;
}
function escapedAt(source, index) {
    let count = 0;
    for (let cursor = index - 1; cursor >= 0 && source.charAt(cursor) === "\\"; cursor--) {
        count++;
    }
    return count % 2 === 1;
}
function addToNote(note, change) {
    note.change += change;
    note.least = Math.min(note.least, note.change);
}
/** The depth after a piece with this note, or null when the depth comes to 0 in it. */
function depthAfter(note, depth) {
    return depth + note.least > 0 ? depth + note.change : null;
}
const GROUP_CLOSER = { "[": "]", "{": "}" };
/** Visit the brackets of one kind, without the escaped ones and those in TeX comments. */
function visitBrackets(text, from, open, visit) {
    const close = GROUP_CLOSER[open];
    for (let cursor = from; cursor < text.length; cursor++) {
        const char = text[cursor];
        if ((char !== "%" && char !== open && char !== close) || escapedAt(text, cursor))
            continue;
        if (char === "%") {
            const newline = text.indexOf("\n", cursor);
            if (newline < 0)
                return;
            cursor = newline;
        }
        else if (visit(char === open ? 1 : -1, cursor + 1)) {
            return;
        }
    }
}
function groupSearch(open) {
    const notes = new PieceNotes(text => {
        const note = { change: 0, least: 0 };
        visitBrackets(text, 0, open, change => {
            addToNote(note, change);
            return false;
        });
        return note;
    });
    return {
        scan: (text, from, depth) => {
            let end = null;
            visitBrackets(text, from, open, (change, at) => {
                depth += change;
                if (depth === 0)
                    end = at;
                return depth === 0;
            });
            return end === null ? { depth } : { end };
        },
        pass: (key, text, depth) => depthAfter(notes.of(key, text), depth),
    };
}
const GROUP_SEARCH = { "[": groupSearch("["), "{": groupSearch("{") };
/** The end of the group that opens at `from`, or null when nothing closes it. */
function balancedGroupEnd(source, from, open) {
    const text = typeof source === "string" ? stringSource(source) : source;
    return text.charAt(from) === open ? text.find(from, GROUP_SEARCH[open]) : null;
}
function bracketedGroupEnd(text, from) {
    return balancedGroupEnd(text, from, '[');
}
function skipPandocSp(text, from) {
    let cursor = from;
    while (text[cursor] === ' ' || text[cursor] === '\t')
        cursor++;
    if (text.startsWith('\r\n', cursor)) {
        cursor += 2;
    }
    else if (text[cursor] === '\n' || text[cursor] === '\r') {
        cursor++;
    }
    else {
        return cursor;
    }
    while (text[cursor] === ' ' || text[cursor] === '\t')
        cursor++;
    return cursor;
}
function controlWordEnd(text, from) {
    const match = /^\\[\p{L}][\p{L}@]*/u.exec(text.slice(from));
    if (match === null)
        return null;
    let cursor = from + match[0].length;
    while (text[cursor] === ' ' || text[cursor] === '\t')
        cursor++;
    return cursor;
}
/**
 * Port of LaTeX.Parsing `tokWith`: after optional whitespace, consume either a
 * balanced group, one following control sequence, or exactly one character of
 * ordinary text.
 */
function pandocTokEnd(text, from) {
    var _a;
    let cursor = from;
    while (/\s/u.test((_a = text[cursor]) !== null && _a !== void 0 ? _a : ''))
        cursor++;
    if (text[cursor] === '{')
        return balancedGroupEnd(text, cursor, '{');
    if (text[cursor] === '\\')
        return controlWordEnd(text, cursor);
    if (cursor >= text.length)
        return null;
    if ('#$%&~_^\\{}'.includes(text[cursor]))
        return null;
    return cursor + [...text.slice(cursor)][0].length;
}
function pandocInlineTokenEnd(text, from) {
    if (from >= text.length)
        return null;
    if (text[from] === ' ' || text[from] === '\t') {
        let cursor = from;
        while (text[cursor] === ' ' || text[cursor] === '\t')
            cursor++;
        return cursor;
    }
    if (/\p{L}|\p{N}/u.test(text[from])) {
        const match = /^[\p{L}\p{N}]+/u.exec(text.slice(from));
        return match === null ? null : from + match[0].length;
    }
    if (text[from] === '\\') {
        return controlWordEnd(text, from);
    }
    return from + [...text.slice(from)][0].length;
}
function optionalRawoptEnd(text, from) {
    const start = skipPandocSp(text, from);
    if (text[start] !== '[')
        return from;
    const end = bracketedGroupEnd(text, start);
    return end === null ? from : skipPandocSp(text, end);
}
function skipRawoptsEnd(text, from) {
    let cursor = from;
    for (;;) {
        const next = optionalRawoptEnd(text, cursor);
        if (next === cursor)
            return cursor;
        cursor = next;
    }
}
function bracedEnd(text, from) {
    const cursor = skipPandocSp(text, from);
    return text[cursor] === '{' ? balancedGroupEnd(text, cursor, '{') : null;
}
function optionalBracketEnd(text, from) {
    const cursor = skipPandocSp(text, from);
    if (text[cursor] !== '[')
        return from;
    const end = bracketedGroupEnd(text, cursor);
    return end !== null && end !== void 0 ? end : from;
}
function verbatimEnd(text, from, bracePair = false) {
    if (from >= text.length)
        return null;
    const marker = text[from];
    if (/\s/u.test(marker))
        return null;
    const stop = bracePair && marker === '{' ? '}' : marker;
    const end = text.indexOf(stop, from + 1);
    return end < 0 ? null : end + 1;
}
function consumeCitationArgs(text, from, multi) {
    let cursor = from;
    let consumed = 0;
    do {
        const before = cursor;
        const firstOpt = optionalRawoptEnd(text, cursor);
        cursor = firstOpt;
        const secondOpt = optionalRawoptEnd(text, cursor);
        cursor = secondOpt;
        const groupStart = skipPandocSp(text, cursor);
        if (text[groupStart] !== '{') {
            cursor = before;
            break;
        }
        const groupEnd = balancedGroupEnd(text, groupStart, '{');
        if (groupEnd === null)
            return null;
        cursor = groupEnd;
        consumed++;
    } while (multi);
    return consumed > 0 ? cursor : null;
}
function strategyEnd(strategy, text, from) {
    var _a, _b, _c, _d;
    switch (strategy) {
        case 'zero':
        case 'optional-numeric-bracket':
            return strategy === 'zero' ? from : optionalBracketEnd(text, from);
        case 'tok':
            return pandocTokEnd(text, from);
        case 'optional-tok':
            return (_a = pandocTokEnd(text, from)) !== null && _a !== void 0 ? _a : from;
        case 'two-tok': {
            const first = pandocTokEnd(text, from);
            return first === null ? null : pandocTokEnd(text, first);
        }
        case 'braced':
        case 'skipopts-braced':
        case 'rawopts-braced': {
            const cursor = strategy === 'braced' ? from : skipRawoptsEnd(text, from);
            return bracedEnd(text, cursor);
        }
        case 'rawopts-one-braced': {
            const cursor = skipRawoptsEnd(text, from);
            return bracedEnd(text, cursor);
        }
        case 'braced-tok': {
            const first = bracedEnd(text, from);
            return first === null ? null : pandocTokEnd(text, first);
        }
        case 'braced-sp-tok': {
            const first = bracedEnd(text, from);
            return first === null ? null : pandocTokEnd(text, skipPandocSp(text, first));
        }
        case 'skipopts-tok': {
            const cursor = skipRawoptsEnd(text, from);
            return pandocTokEnd(text, cursor);
        }
        case 'optional-rawopt-tok': {
            const cursor = optionalRawoptEnd(text, from);
            return pandocTokEnd(text, cursor);
        }
        case 'optional-rawopt-two-tok': {
            let cursor = optionalRawoptEnd(text, from);
            const first = pandocTokEnd(text, cursor);
            if (first === null)
                return null;
            cursor = first;
            return pandocTokEnd(text, cursor);
        }
        case 'skipopts-braced-tok': {
            let cursor = skipRawoptsEnd(text, from);
            const group = bracedEnd(text, cursor);
            if (group === null)
                return null;
            return pandocTokEnd(text, group);
        }
        case 'braced-skipopts-tok': {
            const group = bracedEnd(text, from);
            if (group === null)
                return null;
            return pandocTokEnd(text, skipRawoptsEnd(text, group));
        }
        case 'three-braced': {
            let cursor = from;
            for (let i = 0; i < 3; i++) {
                const end = bracedEnd(text, cursor);
                if (end === null)
                    return null;
                cursor = end;
            }
            return cursor;
        }
        case 'three-braced-inline': {
            let cursor = from;
            for (let i = 0; i < 3; i++) {
                const end = bracedEnd(text, cursor);
                if (end === null)
                    return null;
                cursor = end;
            }
            return pandocInlineTokenEnd(text, cursor);
        }
        case 'optional-numeric-bracket-group': {
            const cursor = optionalBracketEnd(text, from);
            return bracedEnd(text, cursor);
        }
        case 'optional-bracket-braced': {
            const cursor = optionalRawoptEnd(text, from);
            return bracedEnd(text, cursor);
        }
        case 'verbatim':
            return verbatimEnd(text, from);
        case 'optional-bracket-verbatim': {
            const cursor = optionalRawoptEnd(text, from);
            return verbatimEnd(text, cursor, true);
        }
        case 'skipopts-braced-verbatim': {
            const cursor = skipRawoptsEnd(text, from);
            const group = bracedEnd(text, cursor);
            return group === null ? null : verbatimEnd(text, group, true);
        }
        case 'citation-single':
            return consumeCitationArgs(text, from, false);
        case 'citation-multi':
            return consumeCitationArgs(text, from, true);
        case 'citation-text': {
            const end = bracedEnd(text, from);
            if (end === null)
                return null;
            const start = skipPandocSp(text, from);
            const body = text.slice(start + 1, end - 1);
            const hasCitation = [...body.matchAll(/\\([A-Za-z@]+)(\*)?/gu)].some(match => {
                var _a;
                const key = match[2] === '*' ? match[1] + '*' : match[1];
                const nested = (_a = PANDOC_INLINE_COMMAND_STRATEGIES[key]) !== null && _a !== void 0 ? _a : PANDOC_INLINE_COMMAND_STRATEGIES[match[1]];
                return nested === 'citation-single' || nested === 'citation-multi' ||
                    nested === 'citation-author';
            });
            return hasCitation ? end : null;
        }
        case 'citation-author':
            return consumeCitationArgs(text, from, false);
        case 'skipopts-group': {
            const cursor = skipRawoptsEnd(text, from);
            return bracedEnd(text, cursor);
        }
        case 'roman': {
            let cursor = from;
            while (/\s/u.test((_b = text[cursor]) !== null && _b !== void 0 ? _b : ''))
                cursor++;
            if (text[cursor] === '{')
                return bracedEnd(text, cursor);
            const match = /^\d+/u.exec(text.slice(cursor));
            return match === null ? null : cursor + match[0].length;
        }
        case 'hyperref': {
            const option = optionalRawoptEnd(text, from);
            if (option !== from) {
                return pandocTokEnd(text, option);
            }
            let cursor = from;
            for (let i = 0; i < 3; i++) {
                const group = bracedEnd(text, cursor);
                if (group === null)
                    return null;
                cursor = group;
            }
            return pandocTokEnd(text, cursor);
        }
        case 'si-unit': {
            let cursor = optionalRawoptEnd(text, from);
            const group = bracedEnd(text, cursor);
            if (group !== null)
                return group;
            return pandocTokEnd(text, cursor);
        }
        case 'si-value-unit': {
            let cursor = skipRawoptsEnd(text, from);
            const value = bracedEnd(text, cursor);
            if (value === null)
                return null;
            cursor = optionalRawoptEnd(text, value);
            const unit = bracedEnd(text, cursor);
            return unit !== null && unit !== void 0 ? unit : pandocTokEnd(text, cursor);
        }
        case 'si-list-unit': {
            let cursor = optionalRawoptEnd(text, from);
            const values = bracedEnd(text, cursor);
            if (values === null)
                return null;
            cursor = values;
            return (_c = bracedEnd(text, cursor)) !== null && _c !== void 0 ? _c : pandocTokEnd(text, cursor);
        }
        case 'si-range':
        case 'si-range-unit': {
            let cursor = skipRawoptsEnd(text, from);
            for (let i = 0; i < 2; i++) {
                const value = bracedEnd(text, cursor);
                if (value === null)
                    return null;
                cursor = optionalRawoptEnd(text, value);
            }
            if (strategy === 'si-range')
                return cursor;
            return (_d = bracedEnd(text, cursor)) !== null && _d !== void 0 ? _d : pandocTokEnd(text, cursor);
        }
        case 'until-fi': {
            const match = /\\fi\b/u.exec(text.slice(from));
            return match === null
                ? null
                : skipHorizontalSpace$1(text, from + match.index + match[0].length);
        }
        case 'inlines':
            return text.length;
        case 'raw-command':
            return rawCommandArgsEnd(text, from);
    }
}
/** Port of the default branch of LaTeX.Parsing `getRawCommand`. */
function rawCommandArgsEnd(text, from) {
    let cursor = skipRawoptsEnd(text, from);
    const dimen = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)\s*[A-Za-z]+/u.exec(text.slice(cursor));
    if (dimen !== null)
        cursor += dimen[0].length;
    for (;;) {
        const group = bracedEnd(text, cursor);
        if (group === null)
            return cursor;
        cursor = group;
    }
}
function controlSequenceEnd(source, from) {
    if (source.charAt(from) !== "\\") {
        return null;
    }
    const match = /^\\(?:[A-Za-z@]+|.)/u.exec(source.lineFrom(from));
    return match === null ? null : from + match[0].length;
}
function genericBlockCommandEnd(source, initialEnd) {
    let cursor = initialEnd;
    let end = initialEnd;
    while (true) {
        const argumentStart = skipWhitespace(source, cursor);
        const char = source.charAt(argumentStart);
        if (char !== "[" && char !== "{") {
            break;
        }
        const argumentEnd = balancedGroupEnd(source, argumentStart, char);
        if (argumentEnd === null) {
            break;
        }
        cursor = argumentEnd;
        end = argumentEnd;
    }
    return end;
}
function newCommandDefinitionEnd(source, initialEnd) {
    let cursor = skipWhitespace(source, initialEnd);
    if (source.charAt(cursor) === "*") {
        cursor = skipWhitespace(source, cursor + 1);
    }
    if (source.charAt(cursor) === "{") {
        const end = balancedGroupEnd(source, cursor, "{");
        if (end === null) {
            return null;
        }
        cursor = end;
    }
    else {
        const end = controlSequenceEnd(source, cursor);
        if (end === null) {
            return null;
        }
        cursor = end;
    }
    cursor = skipWhitespace(source, cursor);
    for (let optional = 0; optional < 2 && source.charAt(cursor) === "["; optional++) {
        const end = balancedGroupEnd(source, cursor, "[");
        if (end === null) {
            return null;
        }
        cursor = skipWhitespace(source, end);
    }
    if (source.charAt(cursor) === "{") {
        return balancedGroupEnd(source, cursor, "{");
    }
    return controlSequenceEnd(source, cursor);
}
function newEnvironmentDefinitionEnd(source, initialEnd) {
    let cursor = skipWhitespace(source, initialEnd);
    if (source.charAt(cursor) === "*") {
        cursor = skipWhitespace(source, cursor + 1);
    }
    const nameEnd = balancedGroupEnd(source, cursor, "{");
    if (nameEnd === null) {
        return null;
    }
    cursor = skipWhitespace(source, nameEnd);
    for (let optional = 0; optional < 2 && source.charAt(cursor) === "["; optional++) {
        const end = balancedGroupEnd(source, cursor, "[");
        if (end === null) {
            return null;
        }
        cursor = skipWhitespace(source, end);
    }
    for (let body = 0; body < 2; body++) {
        const end = balancedGroupEnd(source, cursor, "{");
        if (end === null) {
            return null;
        }
        cursor = skipWhitespace(source, end);
    }
    return cursor;
}
function defCommandEnd(source, initialEnd) {
    let cursor = skipHorizontalSpace$1(source, initialEnd);
    const nameEnd = controlSequenceEnd(source, cursor);
    if (nameEnd === null) {
        return null;
    }
    cursor = nameEnd;
    for (;;) {
        const char = source.charAt(cursor);
        if (char === "{") {
            return balancedGroupEnd(source, cursor, "{");
        }
        if (char === "\n" || char === "") {
            return null;
        }
        cursor++;
    }
}
function lineEnd(source, from) {
    return from + source.lineFrom(from).replace(/[ \t]+$/u, "").length;
}
function rawLatexCommandEnd(source, from) {
    const match = CONTROL_SEQUENCE_RE.exec(source.lineFrom(from));
    if (match === null) {
        return null;
    }
    const name = match[1];
    const initialEnd = from + match[0].length;
    if (name === "global") {
        return rawLatexCommandEnd(source, skipWhitespace(source, initialEnd));
    }
    if (NEW_COMMAND_DEFINITIONS.has(name)) {
        return newCommandDefinitionEnd(source, initialEnd);
    }
    if (NEW_ENVIRONMENT_DEFINITIONS.has(name)) {
        return newEnvironmentDefinitionEnd(source, initialEnd);
    }
    if (DEF_COMMANDS.has(name)) {
        return defCommandEnd(source, initialEnd);
    }
    if (name === "let" || name === "newif") {
        return lineEnd(source, initialEnd);
    }
    if (!PANDOC_BLOCK_COMMAND_NAMES.has(name)) {
        return null;
    }
    return genericBlockCommandEnd(source, initialEnd);
}
/**
 * Port of LaTeX.hs `blockCommand.rawMaybeBlock` + Parsing.hs `getRawCommand`
 * for a command which is neither a definite block command nor a macro
 * definition. Pandoc first rejects names owned by `isInlineCommand`, then
 * accepts ordinary options/braced arguments and promotes the sequence only
 * when the physical line contains block commands and nothing else.
 *
 * The inline-command set is generated from the pinned Pandoc `inlineCommands`
 * construction in `pandoc-inline-commands.ts`; this function therefore does
 * not maintain an independent inline/block classification.
 */
function genericRawCommandUnitEnd(source, from) {
    const match = CONTROL_SEQUENCE_RE.exec(source.lineFrom(from));
    if (match === null ||
        match[1] === 'begin' ||
        match[1] === 'end' ||
        match[1] === 'and' ||
        PANDOC_INLINE_COMMAND_NAMES.has(match[1])) {
        return null;
    }
    let cursor = from + match[0].length;
    for (;;) {
        const beforeSpace = cursor;
        const argumentStart = skipHorizontalSpace$1(source, cursor);
        const opener = source.charAt(argumentStart);
        if (opener === '[' || opener === '{') {
            const end = balancedGroupEnd(source, argumentStart, opener);
            if (end === null)
                return null;
            cursor = end;
            continue;
        }
        // Beamer overlay specifications are part of Pandoc's `skipopts`.
        if (opener === '<') {
            const width = source.lineFrom(argumentStart).indexOf('>');
            if (width < 0)
                return null;
            cursor = argumentStart + width + 1;
            continue;
        }
        // Horizontal whitespace belongs to the raw command only when followed by
        // an owned argument. Otherwise it remains the block-line gap.
        cursor = beforeSpace;
        break;
    }
    return cursor;
}
function genericRawMaybeBlockEnd(source, from) {
    const first = genericRawCommandUnitEnd(source, from);
    if (first === null)
        return null;
    let cursor = first;
    // Pandoc `rest <- many blockCommand`: adjacent block commands with no
    // intervening space are one raw block. A known inline command aborts the
    // generic promotion, exactly as `guard $ not $ isInlineCommand name` does.
    while (source.charAt(cursor) === '\\') {
        const environment = rawLatexEnvironmentAtStart(source.lineFrom(cursor));
        let consumed = null;
        if (environment !== null) {
            consumed = environmentEnd(source, cursor, environment);
        }
        consumed !== null && consumed !== void 0 ? consumed : (consumed = rawLatexCommandEnd(source, cursor));
        consumed !== null && consumed !== void 0 ? consumed : (consumed = genericRawCommandUnitEnd(source, cursor));
        if (consumed === null)
            return null;
        cursor = consumed;
    }
    return atLineEnd(source, skipHorizontalSpace$1(source, cursor)) ? cursor : null;
}
/** Whether a line end (LF or CRLF) or the end of the source is at `at`. */
function atLineEnd(source, at) {
    const char = source.charAt(at);
    return char === '' || char === '\n' || (char === '\r' && source.charAt(at + 1) === '\n');
}
/**
 * Return the offset immediately after the balanced closing environment.
 * `text` must start at the authored `\\begin{...}`. Newlines and arbitrary
 * blank lines are allowed. Same-name nesting is balanced, and TeX comments do
 * not contribute fake open/close tokens.
 */
function rawLatexEnvironmentEnd(text, environment) {
    return latexEnvironmentAtStart(text) === environment
        ? environmentEnd(stringSource(text), 0, environment)
        : null;
}
const ENVIRONMENT_TOKEN_RE = /\\(begin|end)\{([A-Za-z@]+\*?)\}|%/gu;
/** Visit each `\\begin` and `\\end` from `from` on that is not in a TeX comment. */
function visitEnvironments(text, from, visit) {
    const token = new RegExp(ENVIRONMENT_TOKEN_RE);
    token.lastIndex = from;
    for (let match = token.exec(text); match !== null; match = token.exec(text)) {
        if (match[0] !== "%") {
            if (visit(match[2], match[1] === "begin" ? 1 : -1, token.lastIndex))
                return;
        }
        else if (!escapedAt(text, match.index)) {
            const newline = text.indexOf("\n", match.index);
            if (newline < 0)
                return;
            token.lastIndex = newline;
        }
    }
}
const environmentNotes = new PieceNotes(text => {
    const notes = new Map();
    visitEnvironments(text, 0, (name, change) => {
        var _a;
        const note = (_a = notes.get(name)) !== null && _a !== void 0 ? _a : { change: 0, least: 0 };
        addToNote(note, change);
        notes.set(name, note);
        return false;
    });
    return notes;
});
/** The end of the environment that opens at `from`, or null when nothing closes it. */
function environmentEnd(source, from, environment) {
    return source.find(from, {
        scan: (text, start, depth) => {
            let end = null;
            visitEnvironments(text, start, (name, change, at) => {
                if (name !== environment)
                    return false;
                depth += change;
                if (depth === 0)
                    end = at;
                return depth === 0;
            });
            return end === null ? { depth } : { end };
        },
        pass: (key, text, depth) => {
            const note = environmentNotes.of(key, text).get(environment);
            return note === undefined ? depth : depthAfter(note, depth);
        },
    });
}
/**
 * Recognize the LaTeX math environments that Pandoc's Markdown reader keeps as
 * RawInline(tex). This is the exact `inlineEnvironments` set from Pandoc
 * 3.10.2 Text/Pandoc/Readers/LaTeX/Math.hs at the pinned reference commit.
 *
 * Pandoc's AST classification and the editor's visual rendering are separate:
 * these remain RawInline(tex) syntax nodes, while callers may render the
 * complete environment as mathematics. `math` is inline; the other admitted
 * environments are display mathematics.
 */
function pandocLatexMathEnvironmentAtStart(text) {
    const environment = latexEnvironmentAtStart(text);
    if (environment === null || !PANDOC_INLINE_ENVIRONMENTS.has(environment)) {
        return null;
    }
    const end = rawLatexEnvironmentEnd(text, environment);
    return end === null
        ? null
        : { environment, display: environment !== "math", end };
}
/**
 * End offset for Pandoc RawInline(tex) syntax beginning with a LaTeX control
 * word or one of Pandoc's LaTeX inline environments.
 *
 * Reference implementation: Pandoc 3.10.2 `rawLaTeXInline` in
 * Text/Pandoc/Readers/LaTeX.hs (lines 196-207). Control-word consumption is
 * driven by the generated upstream strategy table rather than a local arity
 * heuristic.
 */
function rawLatexInlineEndAtStart(text) {
    var _a;
    const environment = latexEnvironmentAtStart(text);
    if (environment !== null) {
        if (!PANDOC_INLINE_ENVIRONMENTS.has(environment)) {
            return null;
        }
        return rawLatexEnvironmentEnd(text, environment);
    }
    const command = RAW_INLINE_CONTROL_WORD_RE.exec(text);
    if (command === null) {
        return null;
    }
    const name = command[1];
    const starredName = command[2] === '*' ? name + '*' : name;
    const strategy = (_a = PANDOC_INLINE_COMMAND_STRATEGIES[starredName]) !== null && _a !== void 0 ? _a : PANDOC_INLINE_COMMAND_STRATEGIES[name];
    const cursor = skipHorizontalSpace$1(text, command[0].length);
    const end = strategy === undefined
        ? (PANDOC_BLOCK_COMMAND_NAMES.has(name) ? null : rawCommandArgsEnd(text, cursor))
        : strategyEnd(strategy, text, cursor);
    if (end === null)
        return null;
    let finalEnd = end;
    while (text.startsWith('{}', finalEnd))
        finalEnd += 2;
    return finalEnd;
}
/** Exact end of one editor-supported Pandoc RawBlock(tex) source unit. */
function rawLatexBlockEndAtStart(text) {
    return rawLatexBlockEnd(stringSource(text), 0);
}
function rawLatexBlockEnd(source, from) {
    var _a;
    const environment = rawLatexEnvironmentAtStart(source.lineFrom(from));
    if (environment !== null) {
        return environmentEnd(source, from, environment);
    }
    return (_a = rawLatexCommandEnd(source, from)) !== null && _a !== void 0 ? _a : genericRawMaybeBlockEnd(source, from);
}
/**
 * End of one Pandoc Markdown `rawTeXBlock`, which may aggregate several
 * adjacent LaTeX blocks.
 *
 * Reference implementation: Pandoc 3.10.2 commit
 * f2ee5dfee866aab007a33552acc6bc01810c6918,
 * Text/Pandoc/Readers/Markdown.hs `rawTeXBlock`:
 * `many1 ((<>) <$> rawLaTeXBlock <*> spnl')`; `spnl'` accepts horizontal
 * whitespace plus at most one newline not followed by another newline.
 * Consequently adjacent raw blocks coalesce, but a blank line separates them.
 */
function rawLatexBlockSequenceEnd(source, from) {
    const firstEnd = rawLatexBlockEnd(source, from);
    if (firstEnd === null)
        return null;
    let end = firstEnd;
    for (;;) {
        let next = skipHorizontalSpace$1(source, end);
        if (source.charAt(next) !== "" && atLineEnd(source, next)) {
            next = skipHorizontalSpace$1(source, next + (source.charAt(next) === "\r" ? 2 : 1));
            // `spnl'` refuses the optional newline when it would create a blank line.
            if (atLineEnd(source, next))
                break;
        }
        const nextEnd = rawLatexBlockEnd(source, next);
        if (nextEnd === null)
            break;
        end = nextEnd;
    }
    return end;
}
/** `rawLatexBlockSequenceEnd` of a string that starts with the block. */
function rawLatexBlockSequenceEndAtStart(text) {
    return rawLatexBlockSequenceEnd(stringSource(text), 0);
}
/**
 * Reconstruct the semantic raw-block source from parser-owned content ranges.
 * Container syntax such as `> ` or list indentation lives in the gaps between
 * these ranges and is therefore omitted, matching Pandoc's RawBlock payload.
 */
function rawBlockSourceFromNode(node, read) {
    const content = node.getChildren("RawBlockContent");
    if (content.length === 0) {
        return read(node.from, node.to);
    }
    return content.map((range) => read(range.from, range.to)).join("");
}
function rawBlockLineRangesFromNode(node, read) {
    const content = node.getChildren("RawBlockContent");
    if (content.length === 0) {
        return [{ from: node.from, to: node.to }];
    }
    return content.map((range) => ({
        from: range.from,
        to: range.to > range.from && read(range.to - 1, range.to) === "\n" ? range.to - 1 : range.to,
    }));
}

/**
 * Pandoc raw-TeX block grammar. Reference implementation: Pandoc 3.10.2
 * commit f2ee5dfee866aab007a33552acc6bc01810c6918,
 * src/Text/Pandoc/Readers/LaTeX.hs `rawLaTeXBlock` (line 153).
 */
/** Pandoc-compatible block parser for raw non-math LaTeX environments. */
/**
 * Pandoc does not let a raw-TeX block preempt an inline construct that began
 * on an earlier physical line. In particular, Markdown.hs `symbol` only tests
 * `notFollowedBy rawTeXBlock` when the inline parser actually reaches that
 * backslash; higher-priority parsers such as `math` and `code` consume their
 * complete source first.
 *
 * Lezer decides whether a new block interrupts a leaf before it performs the
 * leaf's inline parse, so replay the fork's own inline parser here and suppress
 * the block boundary when an already-open inline node spans this position.
 * This is not a second syntax rule: the authoritative recognition is the same
 * configured Pandoc inline parser.
 */
function earlierInlineSpansPosition(ctx, leaf, position) {
    return leafInlineElements(ctx, leaf)
        .some(element => element.from < position && element.to > position);
}
const BLANK_LINE = /^[ \t\r]*$/u;
const inlineElementsOfLeaf = new WeakMap();
/**
 * The inline parse of the source that `leaf` can own: from its start to the
 * next blank line. A blank line ends every leaf block (Pandoc `para` stops at
 * `blanklines`), so no inline construct of the leaf reaches past it. Each line
 * of one leaf asks for the same source, so the leaf keeps the parse.
 */
function leafInlineElements(ctx, leaf) {
    const known = inlineElementsOfLeaf.get(leaf);
    if (known !== undefined) {
        return known;
    }
    const ahead = ctx.lookahead(leaf.start);
    let end = 0;
    for (const line of ahead.lines(ctx.lineStart - leaf.start)) {
        if (BLANK_LINE.test(line.text))
            break;
        end = line.from + line.text.length - leaf.start;
    }
    const elements = ctx.parser.parseInline(ahead.slice(0, end), leaf.start);
    inlineElementsOfLeaf.set(leaf, elements);
    return elements;
}
const rawLatexBlockParser = {
    name: "raw-latex-block",
    before: "HTMLBlock",
    endLeaf: (ctx, line, leaf) => {
        if (!rawLatexBlockStartsAt(line.text.slice(line.pos))) {
            return false;
        }
        const position = ctx.lineStart + line.pos;
        return !earlierInlineSpansPosition(ctx, leaf, position);
    },
    parse: (ctx, line) => {
        if (!rawLatexBlockStartsAt(line.text.slice(line.pos))) {
            return false;
        }
        const absoluteStart = ctx.parsedPos + line.pos;
        const relativeEnd = rawLatexBlockSequenceEnd(ctx.lookahead(absoluteStart), 0);
        if (relativeEnd === null) {
            return false;
        }
        const absoluteEnd = absoluteStart + relativeEnd;
        const blockStart = ctx.lineStart + line.pos;
        const content = [];
        let firstLine = true;
        // Advance only after a complete closing environment is known to exist.
        // This keeps an unterminated environment ordinary editable source rather
        // than consuming the rest of the document speculatively.
        ctx.beginOpaqueBlock();
        try {
            while (absoluteEnd > ctx.parsedPos + line.text.length) {
                const contentFrom = ctx.lineStart + (firstLine ? line.pos : line.basePos);
                const contentTo = ctx.lineStart + line.text.length + 1;
                content.push(ctx.elt("RawBlockContent", contentFrom, contentTo));
                firstLine = false;
                if (!ctx.nextLine()) {
                    return false;
                }
            }
        }
        finally {
            ctx.endOpaqueBlock();
        }
        const closePos = absoluteEnd - ctx.parsedPos;
        const blockEnd = ctx.lineStart + closePos;
        const finalFrom = ctx.lineStart + (firstLine ? line.pos : line.basePos);
        content.push(ctx.elt("RawBlockContent", finalFrom, blockEnd));
        ctx.addElement(ctx.elt("RawBlock", blockStart, blockEnd, content));
        // Pandoc permits ordinary Markdown after the closing environment on the
        // same physical line. Leave that suffix for the normal block parser.
        if (line.text.slice(closePos).trim() !== "") {
            line.moveBase(closePos);
            return null;
        }
        ctx.nextLine();
        return true;
    },
};
/**
 * Pandoc RawInline(tex) adapter. Math delimiters run before this parser; raw
 * TeX runs before CommonMark's Escape parser, matching Markdown.hs where
 * `math <|> escaped... <|> rawLaTeXInline'` decides a backslash-led inline.
 */
const rawLatexInlineParser = {
    name: "raw-latex-inline",
    before: "Escape",
    parse: (ctx, next, pos) => {
        if (next !== 92) { // backslash
            return -1;
        }
        const localFrom = pos - ctx.offset;
        const relativeEnd = rawLatexInlineEndAtStart(ctx.text.slice(localFrom));
        if (relativeEnd === null) {
            return -1;
        }
        const to = pos + relativeEnd;
        return ctx.addElement(ctx.elt("RawInline", pos, to, [
            ctx.elt("RawInlineContent", pos, to),
        ]));
    },
};

/**
 * Pandoc strikeout grammar.
 *
 * Reference implementation: Pandoc 3.10.2 commit
 * f2ee5dfee866aab007a33552acc6bc01810c6918,
 * Text/Pandoc/Readers/Markdown.hs `strikeout`, `strikeStart`, `strikeEnd`,
 * and `inlinesBetween` (around lines 1750-1765).
 */
function codeSpanEnd$1(text, from) {
    if (text[from] !== '`')
        return from;
    let width = 1;
    while (text[from + width] === '`')
        width++;
    const mark = '`'.repeat(width);
    const end = text.indexOf(mark, from + width);
    return end < 0 ? from : end + width;
}
function mathEnd(text, from) {
    let close;
    let cursor = from;
    if (text.startsWith('$$', from)) {
        close = '$$';
        cursor += 2;
    }
    else if (text[from] === '$') {
        close = '$';
        cursor++;
    }
    else if (text.startsWith('\\(', from)) {
        close = '\\)';
        cursor += 2;
    }
    else if (text.startsWith('\\[', from)) {
        close = '\\]';
        cursor += 2;
    }
    if (close === undefined)
        return from;
    while (cursor < text.length) {
        if (text.startsWith(close, cursor))
            return cursor + close.length;
        if (text[cursor] === '\\')
            cursor++;
        cursor++;
    }
    return from;
}
function strikeEnd(text, from) {
    for (let cursor = from; cursor < text.length;) {
        if (text.startsWith('~~', cursor))
            return cursor;
        if (text[cursor] === '\\') {
            cursor += Math.min(2, text.length - cursor);
            continue;
        }
        const codeEnd = codeSpanEnd$1(text, cursor);
        if (codeEnd !== cursor) {
            cursor = codeEnd;
            continue;
        }
        const equationEnd = mathEnd(text, cursor);
        if (equationEnd !== cursor) {
            cursor = equationEnd;
            continue;
        }
        cursor++;
    }
    return -1;
}
const pandocStrikeoutParser = {
    name: 'pandoc-strikeout',
    before: 'Emphasis',
    parse: (ctx, next, pos) => {
        if (next !== 126 || ctx.char(pos + 1) !== 126 || ctx.char(pos + 2) === 126)
            return -1;
        const contentFrom = pos + 2;
        const first = ctx.char(contentFrom);
        if (first < 0 || /\s/u.test(String.fromCodePoint(first)))
            return -1;
        const localFrom = contentFrom - ctx.offset;
        const localClose = strikeEnd(ctx.text, localFrom);
        if (localClose < 0 || localClose === localFrom)
            return -1;
        const closeFrom = ctx.offset + localClose;
        const to = closeFrom + 2;
        return ctx.addElement(ctx.elt('Strikethrough', pos, to, [
            ctx.elt('StrikethroughMark', pos, contentFrom),
            ...ctx.parser.parseInline(ctx.text.slice(localFrom, localClose), contentFrom),
            ctx.elt('StrikethroughMark', closeFrom, to),
        ]));
    },
};

/**
 * Pandoc table grammar: pipe, grid, simple and multiline tables.
 *
 * Reference implementation: Pandoc 3.10.2 commit
 * f2ee5dfee866aab007a33552acc6bc01810c6918,
 * src/Text/Pandoc/Readers/Markdown.hs `gridTable` (line 1407), `pipeBreak`
 * (line 1426), `pipeTable` (line 1436), `pipeTableRow` (line 1467),
 * `pipeTableCell` (line 1483), `pipeTableHeaderPart` (line 1489), and
 * `scanForPipe`. Grid-table geometry ultimately delegates there to
 * Text/Pandoc/Parsing.hs `gridTableWith'`.
 *
 * Recognition tests in test/pandoc-table-differential-oracle.spec.ts use the
 * real Pandoc JSON reader as the semantic oracle.
 */
function skipHorizontalSpace(text, from = 0) {
    let cursor = from;
    while (text[cursor] === ' ' || text[cursor] === '\t')
        cursor++;
    return cursor;
}
function previousNonspace(text) {
    let cursor = text.length - 1;
    while (cursor >= 0 && (text[cursor] === ' ' || text[cursor] === '\t'))
        cursor--;
    return cursor;
}
function codeSpanEnd(text, from) {
    if (text[from] !== '`')
        return from;
    let width = 1;
    while (text[from + width] === '`')
        width++;
    const mark = '`'.repeat(width);
    const end = text.indexOf(mark, from + width);
    return end < 0 ? from : end + width;
}
// Raw HTML as `rawHtml` reads it: a comment, a processing instruction, or a tag
// whose attribute values are complete. `<` before anything else is a letter.
const RAW_HTML_RE = /^<(?:!--(?!-?>)[\s\S]*?-->|\?[\s\S]*?\?>|\/[a-zA-Z][^>]*>|[a-zA-Z][\w:-]*(?:\s+[a-zA-Z:_][\w.:-]*(?:\s*=\s*(?:[^\s"'=<>`]+|'[^']*'|"[^"]*"))?)*\s*\/?>)/u;
function htmlInlineEnd(text, from) {
    const html = RAW_HTML_RE.exec(text.slice(from));
    return html === null ? from : from + html[0].length;
}
/**
 * The end of the chunk of a pipe-table row that starts at a position: one
 * character, or one of the chunks in which Pandoc's `pipeTableRow` reads no
 * separator: code, math, raw HTML, an escaped character, and raw inline LaTeX.
 */
function pipeChunkEnd(row, from) {
    switch (row[from]) {
        case '`': {
            const end = codeSpanEnd(row, from);
            return end > from ? end : from + 1;
        }
        case '$': {
            const end = mathEndAt(row, from);
            return end > from ? end : from + 1;
        }
        case '<': {
            const end = htmlInlineEnd(row, from);
            return end > from ? end : from + 1;
        }
        case '\\': {
            const mathEnd = mathEndAt(row, from);
            if (mathEnd > from)
                return mathEnd;
            const rawEnd = rawLatexInlineEndAtStart(row.slice(from));
            return rawEnd !== null ? from + rawEnd : Math.min(from + 2, row.length);
        }
        default:
            return from + 1;
    }
}
/** The pipes of a row that separate cells. */
function pipeSeparators(line) {
    const result = [];
    for (let cursor = 0; cursor < line.length; cursor = pipeChunkEnd(line, cursor)) {
        if (line[cursor] === '|')
            result.push(cursor);
    }
    return result;
}
/** Port of Pandoc `pipeTableRow`: split a physical row only at real pipe separators. */
function scanPipeRow(line) {
    const separators = pipeSeparators(line);
    if (separators.length === 0)
        return null;
    const contentStart = skipHorizontalSpace(line);
    const contentEnd = previousNonspace(line);
    const leadingPipe = separators[0] === contentStart;
    const trailingPipe = separators[separators.length - 1] === contentEnd;
    const cells = [];
    let from = leadingPipe ? separators[0] + 1 : contentStart;
    const firstSeparator = leadingPipe ? 1 : 0;
    for (let index = firstSeparator; index < separators.length; index++) {
        cells.push({ from, to: separators[index] });
        from = separators[index] + 1;
    }
    if (!trailingPipe)
        cells.push({ from, to: line.length });
    // Pandoc admits a one-column row only when an outer pipe makes it
    // unambiguously tabular.
    if (cells.length === 1 && !leadingPipe && !trailingPipe)
        return null;
    return { cells, separators, leadingPipe, trailingPipe };
}
/** Port of Pandoc `pipeBreak` + `pipeTableHeaderPart`. */
function scanPipeDelimiter(line) {
    let source = line.trim();
    const leadingPipe = source.startsWith('|');
    const trailingPipe = source.endsWith('|');
    if (leadingPipe)
        source = source.slice(1);
    if (trailingPipe)
        source = source.slice(0, -1);
    if (source.trim() === '')
        return null;
    const parts = source.split(/[|+]/u);
    if (parts.some(part => !/^\s*:?-+:?\s*$/u.test(part)))
        return null;
    if (parts.length === 1 && !leadingPipe && !trailingPipe)
        return null;
    return { columns: parts.length };
}
function trimmedSpan(line, span) {
    let from = span.from;
    let to = span.to;
    while (from < to && (line[from] === ' ' || line[from] === '\t'))
        from++;
    while (to > from && (line[to - 1] === ' ' || line[to - 1] === '\t'))
        to--;
    return { from, to };
}
function pipeRowElement(ctx, name, line, absoluteStart) {
    const scanned = scanPipeRow(line);
    if (scanned === null)
        return null;
    const elements = [];
    for (const separator of scanned.separators) {
        elements.push(ctx.elt('TableDelimiter', absoluteStart + separator, absoluteStart + separator + 1));
    }
    for (const rawCell of scanned.cells) {
        const cell = trimmedSpan(line, rawCell);
        if (cell.from === cell.to)
            continue;
        elements.push(ctx.elt('TableCell', absoluteStart + cell.from, absoluteStart + cell.to, ctx.parser.parseInline(line.slice(cell.from, cell.to), absoluteStart + cell.from)));
    }
    elements.sort((a, b) => a.from - b.from || a.to - b.to);
    return ctx.elt(name, absoluteStart, absoluteStart + line.length, elements);
}
class PandocPipeTableParser {
    constructor() {
        this.rows = null;
        this.columns = 0;
    }
    addTable(ctx, leaf) {
        if (this.rows === false || this.rows === null)
            return false;
        ctx.addLeafElement(leaf, ctx.elt('Table', leaf.start, leaf.start + leaf.content.length, this.rows));
        this.rows = false;
        return true;
    }
    nextLine(ctx, line, leaf) {
        const text = line.text.slice(line.pos);
        const absoluteStart = ctx.lineStart + line.pos;
        if (this.rows === null) {
            const delimiter = scanPipeDelimiter(text);
            const header = pipeRowElement(ctx, 'TableHeader', leaf.content, leaf.start);
            if (delimiter === null || header === null) {
                this.rows = false;
                return false;
            }
            this.columns = delimiter.columns;
            this.rows = [
                header,
                ctx.elt('TableDelimiter', absoluteStart, absoluteStart + text.length),
            ];
            return false;
        }
        if (this.rows === false)
            return false;
        const row = pipeRowElement(ctx, 'TableRow', text, absoluteStart);
        if (row === null) {
            // Pandoc's `many pipeTableRow` stops before the first non-row. Finish the
            // table without consuming this line so normal block parsing sees it.
            this.addTable(ctx, leaf);
            return true;
        }
        this.rows.push(row);
        return false;
    }
    finish(ctx, leaf) {
        return this.addTable(ctx, leaf);
    }
}
const pipeTableParser = {
    name: 'pipe-table',
    before: 'SetextHeading',
    leaf(_ctx, leaf) {
        return scanPipeRow(leaf.content) === null ? null : new PandocPipeTableParser();
    },
    endLeaf(ctx, line, leaf) {
        // Pandoc's paragraph `endline` does not recognize pipe-table starts as an
        // interrupting block. A pipe table is parsed only when its header begins a
        // fresh block (after a blank or other completed block). The old editor
        // parser inherited GFM-style mid-paragraph table interruption here.
        if (ctx.parser.pandocParagraphContinuation)
            return false;
        if (leaf.parsers.some(parser => parser instanceof PandocPipeTableParser))
            return false;
        const current = line.text.slice(line.basePos);
        if (scanPipeRow(current) === null)
            return false;
        return scanPipeDelimiter(ctx.peekLine()) !== null;
    },
};
function gridSpecs(line, fill) {
    const source = line.trimEnd();
    if (!source.startsWith('+'))
        return undefined;
    const parts = source.slice(1).split('+');
    if (parts.length === 0 || parts[parts.length - 1] !== '')
        return undefined;
    parts.pop();
    const specs = [];
    for (const part of parts) {
        const run = fill === '-' ? '-+' : '=+';
        if (!new RegExp(`^:?${run}:?$`, 'u').test(part))
            return undefined;
        specs.push(part.startsWith(':') && part.endsWith(':')
            ? 'center'
            : part.startsWith(':')
                ? 'left'
                : part.endsWith(':') ? 'right' : null);
    }
    return specs;
}
function collectGridLines(ctx, line) {
    const opening = line.text.slice(line.pos).trimEnd();
    if (gridSpecs(opening, '-') === undefined)
        return undefined;
    const lines = [{ text: opening, start: ctx.lineStart + line.pos }];
    // Composite prefixes (`> `, list indentation, etc.) are stable across a
    // table. `basePos` is the prefix already consumed by the active containers;
    // ordinary nonindent spaces are skipped after it just as on the first line.
    const basePrefix = line.basePos;
    for (const physical of ctx.lookahead(ctx.lineStart).lines()) {
        if (physical.from === ctx.lineStart)
            continue;
        const pos = skipHorizontalSpace(physical.text, Math.min(basePrefix, physical.text.length));
        const text = physical.text.slice(pos).trimEnd();
        if (text[0] !== '+' && text[0] !== '|')
            break;
        lines.push({ text, start: physical.from + pos });
    }
    return lines.length > 1 ? lines : undefined;
}
function gridChar(lines, width, row, column) {
    if (row < 0 || row >= lines.length || column < 0 || column >= width)
        return undefined;
    return column < lines[row].text.length ? lines[row].text[column] : undefined;
}
function scanGridUp(lines, width, top, left, bottom) {
    const rows = new Set();
    for (let row = bottom - 1; row > top; row--) {
        const char = gridChar(lines, width, row, left);
        if (char === '+')
            rows.add(row);
        else if (char !== '|')
            return undefined;
    }
    return rows;
}
function scanGridLeft(lines, width, top, left, bottom, right) {
    if (gridChar(lines, width, bottom, left) !== '+')
        return undefined;
    const columns = new Set();
    for (let column = right - 1; column > left; column--) {
        const char = gridChar(lines, width, bottom, column);
        if (char === '+')
            columns.add(column);
        else if (char !== '-')
            return undefined;
    }
    const rows = scanGridUp(lines, width, top, left, bottom);
    return rows === undefined ? undefined : { rowSeparators: rows, columnSeparators: columns };
}
function scanGridDown(lines, width, top, left, right) {
    const rows = new Set();
    for (let row = top + 1; row < lines.length; row++) {
        const char = gridChar(lines, width, row, right);
        if (char === '+') {
            rows.add(row);
            const leftScan = scanGridLeft(lines, width, top, left, row, right);
            if (leftScan !== undefined) {
                for (const value of leftScan.rowSeparators)
                    rows.add(value);
                return {
                    bottom: row,
                    right,
                    rowSeparators: rows,
                    columnSeparators: leftScan.columnSeparators,
                };
            }
            continue;
        }
        if (char === '|')
            continue;
        // gridtables permits an unterminated final column to extend through
        // arbitrary/missing characters at the padded right edge.
        if (right === width - 1)
            continue;
        return undefined;
    }
    return undefined;
}
function scanGridRightRestOfLine(lines, width, left, bottom) {
    if (gridChar(lines, width, bottom, left) !== '+')
        return false;
    for (let column = left + 1; column < width; column++) {
        const char = gridChar(lines, width, bottom, column);
        if (char !== '+' && char !== '-' && char !== undefined)
            return false;
    }
    return true;
}
function scanGridRestOfLines(lines, width, top, left) {
    for (let row = top + 1; row < lines.length; row++) {
        if (scanGridRightRestOfLine(lines, width, left, row)) {
            return {
                bottom: row,
                right: width - 1,
                rowSeparators: new Set([row]),
                columnSeparators: new Set([width - 1]),
            };
        }
    }
    return undefined;
}
function scanGridRight(lines, width, top, left) {
    const seenColumns = new Set();
    for (let column = left + 1; column < width; column++) {
        const char = gridChar(lines, width, top, column);
        if (char === '-')
            continue;
        if (char !== '+')
            return undefined;
        seenColumns.add(column);
        const down = scanGridDown(lines, width, top, left, column);
        if (down !== undefined) {
            for (const value of seenColumns)
                down.columnSeparators.add(value);
            return down;
        }
        // Exact port of gridtables' `lastCellInRow`: after a failed candidate `+`,
        // a padded line end can become the right edge of one forgiving cell.
        if (gridChar(lines, width, top, column + 1) === undefined) {
            const rest = scanGridRestOfLines(lines, width, top, left);
            if (rest !== undefined)
                return rest;
        }
    }
    return undefined;
}
function traceGrid(physicalLines) {
    var _a, _b, _c;
    const width = Math.max(...physicalLines.map(line => line.text.length));
    if (width < 2)
        return undefined;
    const partSeparators = physicalLines
        // gridtables' `colSpecsInLine` works against the padded CharGrid and only
        // succeeds when the separator reaches the grid's final column. A visually
        // valid but shorter `+===+===+` line in a wider table is therefore cell
        // content, not a part separator.
        .map((line, row) => ({
        row,
        specs: line.text.length === width ? gridSpecs(line.text, '=') : undefined,
    }))
        .filter((entry) => entry.specs !== undefined);
    // gridtables converts `=` separator rows and colon alignment markers to '-'
    // before tracing geometry, but extracts cell content from the original grid.
    const separatorRows = new Set([0, ...partSeparators.map(entry => entry.row)]);
    const tracedLines = physicalLines.map((line, row) => (Object.assign(Object.assign({}, line), { text: separatorRows.has(row) ? line.text.replace(/[=:]/gu, '-') : line.text })));
    const cells = [];
    const rowSeparators = new Set([0]);
    const columnSeparators = new Set([0]);
    const corners = new Set(['0:0']);
    const seen = new Set();
    while (corners.size > 0) {
        const ordered = [...corners]
            .map(key => key.split(':').map(Number))
            .sort(([ar, ac], [br, bc]) => ar - br || ac - bc);
        const [top, left] = ordered[0];
        const key = `${top}:${left}`;
        corners.delete(key);
        if (seen.has(key))
            continue;
        seen.add(key);
        const scan = scanGridRight(tracedLines, width, top, left);
        if (scan === undefined)
            continue;
        cells.push({ top, left, bottom: scan.bottom, right: scan.right });
        for (const value of scan.rowSeparators)
            rowSeparators.add(value);
        for (const value of scan.columnSeparators)
            columnSeparators.add(value);
        corners.add(`${top}:${scan.right}`);
        corners.add(`${scan.bottom}:${left}`);
    }
    if (cells.length === 0)
        return undefined;
    const rows = [...rowSeparators].sort((a, b) => a - b);
    const columns = [...columnSeparators].sort((a, b) => a - b);
    if (rows.length < 2 || columns.length < 2)
        return undefined;
    const headerSeparator = partSeparators.find(entry => rows.includes(entry.row));
    const firstLineSpecs = physicalLines[0].text.length === width
        ? gridSpecs(physicalLines[0].text, '-')
        : undefined;
    const specs = (_c = (_b = (_a = partSeparators[0]) === null || _a === void 0 ? void 0 : _a.specs) !== null && _b !== void 0 ? _b : firstLineSpecs) !== null && _c !== void 0 ? _c : [];
    return {
        cells,
        rowSeparators: rows,
        columnSeparators: columns,
        headerBoundary: headerSeparator === null || headerSeparator === void 0 ? void 0 : headerSeparator.row,
        alignment: Array.from({ length: columns.length - 1 }, (_, index) => { var _a; return (_a = specs[index]) !== null && _a !== void 0 ? _a : null; }),
    };
}
function gridColumnNodeName(alignment) {
    if (alignment === 'left')
        return 'GridTableColumnLeft';
    if (alignment === 'center')
        return 'GridTableColumnCenter';
    if (alignment === 'right')
        return 'GridTableColumnRight';
    return 'GridTableColumnDefault';
}
function gridCellElement(ctx, lines, cell) {
    var _a, _b, _c, _d;
    const physical = lines.slice(cell.top + 1, cell.bottom);
    const spans = physical.map(line => {
        let from = Math.min(cell.left + 1, line.text.length);
        let to = Math.min(cell.right, line.text.length);
        return { line, from, to };
    });
    // Pandoc GridTable.removeOneLeadingSpace drops one leading space iff every
    // physical line in the cell starts with one (empty/missing lines qualify).
    const dropLeading = spans.every(({ line, from, to }) => from >= to || line.text[from] === ' ');
    const lineElements = [];
    for (const span of spans) {
        let from = span.from + (dropLeading && span.from < span.to ? 1 : 0);
        let to = span.to;
        while (to > from && (span.line.text[to - 1] === ' ' || span.line.text[to - 1] === '\t'))
            to--;
        const absoluteFrom = span.line.start + from;
        const absoluteTo = span.line.start + to;
        lineElements.push(ctx.elt('TableCellLine', absoluteFrom, absoluteTo, ctx.parser.parseInline(span.line.text.slice(from, to), absoluteFrom)));
    }
    const from = (_b = (_a = lineElements[0]) === null || _a === void 0 ? void 0 : _a.from) !== null && _b !== void 0 ? _b : lines[cell.top].start + cell.left + 1;
    const to = (_d = (_c = lineElements[lineElements.length - 1]) === null || _c === void 0 ? void 0 : _c.to) !== null && _d !== void 0 ? _d : from;
    return ctx.elt('TableCell', from, to, lineElements);
}
const gridTableParser = {
    name: 'grid-table',
    parse: (ctx, line) => {
        const lines = collectGridLines(ctx, line);
        if (lines === undefined)
            return false;
        const trace = traceGrid(lines);
        if (trace === undefined)
            return false;
        const start = lines[0].start;
        const openingChildren = trace.alignment.map((alignment, index) => {
            const left = trace.columnSeparators[index];
            const right = trace.columnSeparators[index + 1];
            const from = start + Math.min(lines[0].text.length, left + 1);
            const to = start + Math.min(lines[0].text.length, Math.max(left + 1, right));
            return ctx.elt(gridColumnNodeName(alignment), from, to);
        });
        const children = [
            ctx.elt('TableDelimiter', start, start + lines[0].text.length, openingChildren),
        ];
        for (let rowIndex = 0; rowIndex + 1 < trace.rowSeparators.length; rowIndex++) {
            const top = trace.rowSeparators[rowIndex];
            const bottom = trace.rowSeparators[rowIndex + 1];
            const rowCells = trace.cells
                .filter(cell => cell.top === top)
                .sort((a, b) => a.left - b.left)
                .map(cell => gridCellElement(ctx, lines, cell));
            const rowFrom = lines[Math.min(top + 1, lines.length - 1)].start;
            const bottomLine = lines[Math.min(bottom, lines.length - 1)];
            const rowTo = bottomLine.start;
            const isHeader = trace.headerBoundary !== undefined && bottom <= trace.headerBoundary;
            children.push(ctx.elt(isHeader ? 'TableHeader' : 'TableRow', rowFrom, rowTo, rowCells));
        }
        // Preserve authored border ranges for source-aware consumers. Only the
        // first delimiter carries the semantic column children used by the AST.
        for (let index = 1; index < lines.length; index++) {
            if (lines[index].text.startsWith('+')) {
                children.push(ctx.elt('TableDelimiter', lines[index].start, lines[index].start + lines[index].text.length));
            }
        }
        children.sort((a, b) => a.from - b.from || a.to - b.to);
        // Commit BlockContext movement only after the non-mutating trace succeeds.
        for (let index = 1; index < lines.length; index++) {
            if (!ctx.nextLine())
                return false;
        }
        const end = lines[lines.length - 1].start + lines[lines.length - 1].text.length;
        ctx.addElement(ctx.elt('Table', start, end, children));
        ctx.nextLine();
        return true;
    },
};
/** `many1 (dashedLine '-')` after `nonindentSpaces`, alone on a line. */
const DASHED_LINE_RE = /^ {0,3}-+(?:[ \t]+-+)*[ \t]*$/u;
const DASHED_LINE_IN_CONTAINER_RE = /^[> \t]*-[- \t]*$/mu;
/** The first line of what Pandoc tries before the head of a table: a list, code, a div, HTML, a heading, metadata, a caption. */
const beginsEarlierBlock = (text) => /^ {0,3}(?:`{3}|~{3}|:|<|[Tt]able:)|^#|^---[ \t]*$/u.test(text) ||
    (/^ {0,3}[*+-][ \t]/u.test(text) && !/^ {0,3}([*-])[ \t]*\1[ \t]*\1(?:[ \t]*\1)*[ \t]*$/u.test(text));
const isDashed = (text) => DASHED_LINE_RE.test(text);
const isBlank = (text) => text.trim() === '';
const dashedLines = new PieceNotes(text => DASHED_LINE_IN_CONTAINER_RE.test(text));
const dashedLineSearch = {
    scan: (text, from) => {
        const found = DASHED_LINE_IN_CONTAINER_RE.exec(text.slice(from));
        return found === null ? { depth: 0 } : { end: from + found.index + found[0].length };
    },
    pass: (key, text) => (dashedLines.of(key, text) ? null : 0),
};
/** Reads the lines of a block as `table` needs them, and those after a footer only when it exists. */
class TextTableReader {
    constructor(ctx, line) {
        this.ctx = ctx;
        this.lines = [];
        /** Whether a line was read that is not in the containers of the first one. */
        this.ended = false;
        this.ahead = ctx.lookahead(ctx.lineStart);
        this.source = this.ahead.lines();
        this.prefix = line.text.slice(0, line.basePos);
    }
    line(index) {
        while (this.lines.length <= index && !this.ended) {
            const next = this.source.next();
            const text = next.done === true ? undefined : this.textOf(next.value.text, this.lines.length === 0);
            if (next.done === true || text === undefined) {
                this.ended = true;
            }
            else {
                this.lines.push({
                    text,
                    from: next.value.from + Math.min(this.prefix.length, next.value.text.length),
                });
            }
        }
        return this.lines[index];
    }
    /** The line after the marks of the containers, or undefined when it is outside of them. */
    textOf(text, isFirst) {
        const marks = text.slice(0, this.prefix.length);
        if (!isFirst) {
            const isInside = [...this.prefix].every((mark, index) => mark === '>' ? marks[index] === '>' : index >= marks.length || /\s/u.test(marks[index]));
            if (!isInside && !(isBlank(text) && !this.prefix.includes('>')))
                return undefined;
            // The end of a div around the table, which the editor ends there.
            if (/^ {0,3}:{3,}[ \t]*$/u.test(text.slice(marks.length)))
                return undefined;
        }
        return text.slice(marks.length);
    }
    isBlankAt(index) {
        const line = this.line(index);
        return line === undefined || isBlank(line.text);
    }
    /** `tableFooter`, `tableSep`: the `blanklines` of the footer begin with the end of its own line. */
    isDashedAt(index) {
        const line = this.line(index);
        return line !== undefined && isDashed(line.text);
    }
    /** Whether a footer stands after the first line. A long document is not read for it again after an edit. */
    hasFooter() {
        var _a;
        for (let at = 1;; at++) {
            const from = (_a = this.line(at)) === null || _a === void 0 ? void 0 : _a.from;
            const end = from === undefined ? null : this.ahead.find(from - this.ctx.lineStart, dashedLineSearch);
            if (end === null)
                return false;
            for (let line = this.line(at); line !== undefined && line.from + line.text.length < this.ctx.lineStart + end;) {
                line = this.line(++at);
            }
            if (this.isDashedAt(at))
                return true;
        }
    }
    table(header, columns, rows, last) {
        return { lines: this.lines.slice(0, last + 1), header, columns, rows };
    }
    /** `multilineTable`. The rows stand between empty lines, up to the footer. */
    multiline(headless) {
        const first = this.line(0);
        if (first === undefined || !isDashed(first.text) || this.isBlankAt(1) || !this.hasFooter()) {
            return undefined;
        }
        let columns = 0;
        if (!headless) {
            if (this.isDashedAt(1))
                return undefined;
            do
                columns++;
            while (this.line(columns) !== undefined && !this.isDashedAt(columns));
        }
        if (this.line(columns) === undefined || this.isBlankAt(columns + 1))
            return undefined;
        const rows = [[]];
        let at = columns + 1;
        for (; !this.isDashedAt(at); at++) {
            if (this.line(at) === undefined)
                return undefined;
            if (!this.isBlankAt(at))
                rows.at(-1).push(at);
            else if (rows.at(-1).length > 0)
                rows.push([]);
        }
        const filled = rows.filter(row => row.length > 0);
        return filled.length === 0
            ? undefined
            : this.table(headless ? [] : Array.from({ length: columns - 1 }, (_, index) => index + 1), columns, filled, at);
    }
    /** `simpleTable`. Each line is a row, up to an empty line or a footer. */
    simple(headless) {
        var _a;
        const columns = headless ? 0 : 1;
        const dashes = (_a = this.line(columns)) === null || _a === void 0 ? void 0 : _a.text;
        if (dashes === undefined || !isDashed(dashes))
            return undefined;
        // `setextHeader` comes first: one run of dashes at the margin underlines a heading.
        if (!headless && /^-+[ \t]*$/u.test(dashes))
            return undefined;
        let at = columns + 1;
        while (!this.isBlankAt(at) && !this.isDashedAt(at))
            at++;
        const hasFooter = !this.isBlankAt(at);
        return at === columns + 1 || (headless && !hasFooter)
            ? undefined
            : this.table(headless ? [] : [0], columns, Array.from({ length: at - columns - 1 }, (_, index) => [columns + 1 + index]), hasFooter ? at : at - 1);
    }
}
function textColumns(dashed) {
    const runs = [...dashed.matchAll(/-+/gu)];
    return runs.map((run, index) => ({
        from: run.index,
        to: index + 1 < runs.length ? runs[index + 1].index : Number.POSITIVE_INFINITY,
        dashes: run[0].length,
    }));
}
/** Port of Pandoc `alignType`, for the lines of one header cell. */
function textAlignment(lines, dashes) {
    const [shortest] = lines
        .map(line => line.trimEnd())
        .filter(line => line !== '')
        .sort((a, b) => a.length - b.length);
    if (shortest === undefined)
        return null;
    const left = /^[ \t]/u.test(shortest);
    const right = shortest.length < dashes;
    if (left && right)
        return 'center';
    return left ? 'right' : right ? 'left' : null;
}
/** One line of a row, with the part of each cell that stands on it. */
function textRowLine(ctx, line, columns) {
    return ctx.elt('TableRowLine', line.from, line.from + line.text.length, columns.flatMap(column => {
        const cell = trimmedSpan(line.text, {
            from: Math.min(column.from, line.text.length),
            to: Math.min(column.to, line.text.length),
        });
        return cell.from === cell.to
            ? []
            : [ctx.elt('TableCell', line.from + cell.from, line.from + cell.to, ctx.parser.parseInline(line.text.slice(cell.from, cell.to), line.from + cell.from))];
    }));
}
function textTableElement(ctx, { lines, header, columns, rows }) {
    const dashed = lines[columns];
    const spans = textColumns(dashed.text);
    // Without a header, the first row shows the alignment.
    const shown = header.length > 0 ? header : [columns + 1];
    const border = ({ text, from }, children) => ctx.elt('TableDelimiter', from, from + text.trimEnd().length, children);
    const row = (name, indices) => {
        const last = lines[indices[indices.length - 1]];
        return ctx.elt(name, lines[indices[0]].from, last.from + last.text.length, indices.map(index => textRowLine(ctx, lines[index], spans)));
    };
    const children = rows.map(indices => row('TableRow', indices));
    children.push(border(dashed, spans.map(({ from, to, dashes }) => ctx.elt(gridColumnNodeName(textAlignment(shown.map(index => lines[index].text.slice(from, to)), dashes)), dashed.from + from, dashed.from + from + dashes))));
    if (header.length > 0)
        children.push(row('TableHeader', header));
    if (header.length > 0 && header[0] > 0)
        children.push(border(lines[0]));
    const last = lines.length - 1;
    if (last > rows[rows.length - 1].at(-1))
        children.push(border(lines[last]));
    children.sort((a, b) => a.from - b.from);
    return ctx.elt('TextTable', lines[0].from, lines[last].from + lines[last].text.trimEnd().length, children);
}
const textTableParser = {
    name: 'text-table',
    before: 'IndentedCode',
    parse: (ctx, line) => {
        var _a, _b, _c;
        const text = line.text.slice(line.basePos);
        const startsDashed = isDashed(text);
        if (!startsDashed && !DASHED_LINE_IN_CONTAINER_RE.test(ctx.peekLine()))
            return false;
        if (isBlank(text) || beginsEarlierBlock(text))
            return false;
        const reader = new TextTableReader(ctx, line);
        const table = (_c = (_b = (startsDashed ? (_a = reader.multiline(false)) !== null && _a !== void 0 ? _a : reader.simple(true) : undefined)) !== null && _b !== void 0 ? _b : reader.simple(false)) !== null && _c !== void 0 ? _c : (startsDashed ? reader.multiline(true) : undefined);
        if (table === undefined)
            return false;
        const element = textTableElement(ctx, table);
        for (let index = 1; index < table.lines.length; index++)
            ctx.nextLine();
        ctx.addElement(element);
        ctx.nextLine();
        return true;
    },
};

/**
 * Pandoc reference: Pandoc 3.10.2 commit
 * f2ee5dfee866aab007a33552acc6bc01810c6918,
 * src/Text/Pandoc/Readers/Markdown.hs `wikilink` (line 1887), with
 * Ext_wikilinks_title_after_pipe / Ext_wikilinks_title_before_pipe.
 */
const ZknLinkDelimiter = {};
// This parser adds Zettelkasten links to the syntax tree.
const zknLinkParser = function (config) {
    return {
        // This parser should only match zettelkasten-style links
        name: 'zkn-links',
        before: 'Link', // In case of default [[links]], the inner brackets would be detected as links
        parse: (ctx, next, pos) => {
            if (next === 91 && ctx.char(pos + 1) === 91) { // 91 === '['
                ctx.addDelimiter(ZknLinkDelimiter, pos, pos + 2, true, false);
                // Return -1 so the default link parser can add its delimiters
                return -1;
            }
            let opening = null;
            if (next === 93 && ctx.char(pos + 1) === 93) { // 93 === ']'
                opening = ctx.findOpeningDelimiter(ZknLinkDelimiter);
            }
            if (opening === null) {
                return -1;
            }
            const delim = ctx.getDelimiterAt(opening);
            if (delim === null) {
                return -1;
            }
            // A successful wikilink owns both authored opening brackets. Clear any
            // speculative Pandoc-span companions at those exact positions while
            // leaving an earlier outer span opener intact.
            ctx.discardLinkCompanionDelimiters(delim.from, delim.from + 1);
            ctx.discardLinkCompanionDelimiters(delim.from + 1, delim.from + 2);
            // Remove any elements that were parsed internally
            ctx.takeContent(opening);
            ctx.addDelimiter(ZknLinkDelimiter, pos, pos + 2, false, true);
            const contents = ctx.slice(delim.to, pos);
            const pipeIdx = contents.indexOf('|');
            // Pandoc's `wikilink` only rejects control whitespace in the URL side of
            // the construct. With `wikilinks_title_after_pipe`, that is the text
            // before the first pipe; with the inverse dialect it is the text after.
            // Reference: Markdown.hs `wikilink`, guard on `url` immediately before
            // constructing the Link/Image.
            const titleFirst = (config === null || config === void 0 ? void 0 : config.format) === 'title|link';
            const target = pipeIdx < 0
                ? contents
                : titleFirst ? contents.slice(pipeIdx + 1) : contents.slice(0, pipeIdx);
            if (/\n|\r|\f|\t/u.test(target)) {
                return -1;
            }
            const children = [];
            // NOTE: In order to avoid either empty links or empty titles and having
            // to deal with these edge cases, we disallow putting pipes at either the
            // beginning or the end of a link.
            if (pipeIdx > 0 && pipeIdx < contents.length) {
                // The link contains both a link and a title.
                children.push(ctx.elt(titleFirst ? 'ZknLinkTitle' : 'ZknLinkContent', delim.to, delim.to + pipeIdx), ctx.elt('ZknLinkPipe', delim.to + pipeIdx, delim.to + pipeIdx + 1), ctx.elt(titleFirst ? 'ZknLinkContent' : 'ZknLinkTitle', delim.to + pipeIdx + 1, pos));
            }
            else {
                // The link equals the title, no pipe found
                children.push(ctx.elt('ZknLinkContent', delim.to, pos));
            }
            const openingMark = ctx.elt('ZknLinkMark', delim.from, delim.to);
            const closingMark = ctx.elt('ZknLinkMark', pos, pos + 2);
            return ctx.addElement(ctx.elt('ZknLink', delim.from, pos + 2, [openingMark, ...children, closingMark]));
        }
    };
};

/**
 * Pandoc Markdown extensions owned by this @lezer/markdown fork.
 *
 * The grammar is not specified from Zettlr examples. Every rule in this
 * directory names the Pandoc 3.10.2 implementation it ports, pinned at commit
 * f2ee5dfee866aab007a33552acc6bc01810c6918. Differential tests additionally
 * invoke the real `pandoc` reader as an executable oracle.
 */
const pandocNodes = {
    defineNodes: [
        { name: 'YAMLFrontmatter', block: true },
        'YAMLFrontmatterStart',
        'YAMLFrontmatterEnd',
        'Citation',
        'CitationMark',
        'CitationPrefix',
        'CitationSuppressAuthorFlag',
        'CitationAtSign',
        'CitationCitekey',
        'CitationLocator',
        'CitationSuffix',
        'Footnote',
        {
            name: 'FootnoteRef',
            block: true,
            composite: footnoteComposite,
        },
        'FootnoteRefLabel',
        'ZknLink',
        'ZknLinkMark',
        'ZknLinkContent',
        'ZknLinkTitle',
        'ZknLinkPipe',
        'PandocAttribute',
        'PandocAttributeMark',
        {
            name: 'PandocDiv',
            block: true,
            composite: pandocDivComposite,
            endsOpen: endsPandocDiv,
        },
        'PandocDivInfo',
        'PandocDivMark',
        'PandocSpan',
        'PandocSpanMark',
        { name: 'RawBlock', block: true },
        'RawBlockContent',
        'RawInline',
        'RawInlineContent',
        { name: 'Strikethrough', style: { 'Strikethrough/...': highlight.tags.strikethrough } },
        { name: 'StrikethroughMark', style: highlight.tags.processingInstruction },
        { name: 'Table', block: true },
        { name: 'TextTable', block: true },
        'TableHeader',
        'TableRow',
        'TableCell',
        'TableCellLine',
        'TableRowLine',
        'TableDelimiter',
        'GridTableColumnDefault',
        'GridTableColumnLeft',
        'GridTableColumnCenter',
        'GridTableColumnRight',
    ],
};
/**
 * Return the Pandoc-flavored Markdown grammar used by the editor.
 *
 * The four reused Lezer extension implementations correspond to Pandoc's
 * default Ext_strikeout, Ext_superscript, Ext_subscript, and Ext_task_lists.
 * Pandoc reference: Markdown.hs `strikeout` (1749), `superscript` (1763),
 * `subscript` (1776), and list-item task conversion around line 981 at the
 * pinned reference commit above. Their acceptance belongs to the same Pandoc
 * differential corpus as the fork-owned parsers.
 */
function PandocSyntax(options = {}) {
    return [
        pandocNodes,
        {
            referenceLabelBlockers: ['Citation'],
            lazyBlockquotes: true,
            pandocParagraphContinuation: true,
            parseBlock: [
                pandocDivParser,
                rawLatexBlockParser,
                frontmatterParser,
                footnoteRefParser,
                gridTableParser,
                pipeTableParser,
                textTableParser,
            ],
            parseInline: [
                pandocSpanParser,
                inlineMathParser,
                singleBackslashMathParser,
                rawLatexInlineParser,
                pandocStrikeoutParser,
                footnoteParser,
                citationParser,
                zknLinkParser({ format: options.wikilinks }),
                pandocLinkParser,
                pandocAttributesParser,
            ],
        },
    ];
}

function leftOverSpace(node, from, to) {
    let ranges = [];
    for (let n = node.firstChild, pos = from;; n = n.nextSibling) {
        let nextPos = n ? n.from : to;
        if (nextPos > pos)
            ranges.push({ from: pos, to: nextPos });
        if (!n)
            break;
        pos = n.to;
    }
    return ranges;
}
/**
Create a Markdown extension to enable nested parsing on code
blocks and/or embedded HTML.
*/
function parseCode(config) {
    let { codeParser, htmlParser } = config;
    let nest = (node, input) => {
        let id = node.type.id;
        if (codeParser && (id == Type.CodeBlock || id == Type.FencedCode)) {
            let info = "";
            if (id == Type.FencedCode) {
                let infoNode = node.node.getChild(Type.CodeInfo);
                if (infoNode)
                    info = input.read(infoNode.from, infoNode.to);
            }
            let parser = codeParser(info);
            if (parser)
                return { parser, overlay: node => node.type.id == Type.CodeText, bracketed: id == Type.FencedCode };
        }
        else if (htmlParser && (id == Type.HTMLBlock || id == Type.HTMLTag || id == Type.CommentBlock)) {
            return { parser: htmlParser, overlay: leftOverSpace(node.node, node.from, node.to) };
        }
        return null;
    };
    return { nest: [nest] };
}

/**
 * Complete Pandoc-flavored Markdown extension supported by this fork.
 * The reused Lezer extensions correspond to Pandoc's default superscript,
 * subscript, and task-list extensions. Strikeout is fork-owned because GFM's
 * delimiter-run behavior is not Pandoc's `strikeout` parser.
 */
function Pandoc(options = {}) {
    return [Superscript, Subscript, TaskList, PandocSyntax(options)];
}
function createPandocParser(options = {}) {
    return parser.configure(Pandoc(options));
}

exports.Autolink = Autolink;
exports.BlockContext = BlockContext;
exports.CITATION_NODES = NODES;
exports.Element = Element;
exports.Emoji = Emoji;
exports.GFM = GFM;
exports.InlineContext = InlineContext;
exports.LeafBlock = LeafBlock;
exports.Line = Line;
exports.MarkdownParser = MarkdownParser;
exports.Pandoc = Pandoc;
exports.Strikethrough = Strikethrough;
exports.Subscript = Subscript;
exports.Superscript = Superscript;
exports.Table = Table;
exports.TaskList = TaskList;
exports.citationParser = citationParser;
exports.createPandocParser = createPandocParser;
exports.pandocLatexMathEnvironmentAtStart = pandocLatexMathEnvironmentAtStart;
exports.parseCitationLocator = parseCitationLocator;
exports.parseCitationSuffix = parseCitationSuffix;
exports.parseCode = parseCode;
exports.parser = parser;
exports.pipeChunkEnd = pipeChunkEnd;
exports.rawBlockLineRangesFromNode = rawBlockLineRangesFromNode;
exports.rawBlockSourceFromNode = rawBlockSourceFromNode;
exports.rawLatexBlockEndAtStart = rawLatexBlockEndAtStart;
exports.rawLatexBlockSequenceEndAtStart = rawLatexBlockSequenceEndAtStart;
exports.rawLatexBlockStartsAt = rawLatexBlockStartsAt;
exports.rawLatexEnvironmentAtStart = rawLatexEnvironmentAtStart;
exports.rawLatexEnvironmentEnd = rawLatexEnvironmentEnd;
exports.rawLatexInlineEndAtStart = rawLatexInlineEndAtStart;
exports.scanPandocAttributeList = scanPandocAttributeList;
exports.scanPandocFencedDivOpening = scanPandocFencedDivOpening;
