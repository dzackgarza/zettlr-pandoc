-- ZETTLR ZETTELKASTEN-TAG FILTER
--
-- (c) 2021 Hendrik Erz
--
-- This filter removes the tags (`#tag`) of a document. Zettlr runs it in each
-- export of a Markdown document, before the filters of ~/.pandoc. It removes
-- tags when the preference says so, which Zettlr gives in the metadata
-- `zettlr-strip-tags`, or when the document does: the YAML frontmatter property
-- `zettlr.strip_tags` (true or false) goes before the preference.
--
-- What is a tag is the rule of the editor
-- (packages/pandoc-editor/src/parser/zkn-tag-parser.ts): one or two `#` at the
-- start of a text, after a space, or after an opening bracket, then letters,
-- numbers, emojis, `_` and `-`, then at most one `#`. Two things differ:
--
-- * Pandoc reads `\#text` as the text `#text`, so an escaped `#` is a tag here.
-- * `{#` is the start of an identifier (`$$x$$ {#eq:x}`, `: Caption {#tbl:x}`),
--   which the filters after this one read, so a brace starts no tag.

-- This variable will be set to true if the user has set the corresponding
-- option in the preferences.
local strip_tags = false

-- The characters beyond ASCII that are no letter, number or emoji, by their
-- blocks: Lua knows no Unicode classes.
local other_characters = {
  { 0x0080, 0x00A9 }, { 0x00AB, 0x00B1 }, { 0x00B4, 0x00B4 }, { 0x00B6, 0x00B8 },
  { 0x00BB, 0x00BB }, { 0x00BF, 0x00BF }, { 0x00D7, 0x00D7 }, { 0x00F7, 0x00F7 },
  { 0x2000, 0x203B }, { 0x203D, 0x2048 }, { 0x204A, 0x206F }, { 0x20A0, 0x20CF },
  { 0x2200, 0x22FF }, { 0x3000, 0x3004 }, { 0x3008, 0x3020 }, { 0x30FB, 0x30FB },
  { 0xFE10, 0xFE1F }, { 0xFE30, 0xFE6F }, { 0xFF01, 0xFF0F }, { 0xFF1A, 0xFF20 },
  { 0xFF3B, 0xFF40 }, { 0xFF5B, 0xFF65 },
}

local function is_tag_character(code)
  if code < 0x80 then
    return string.char(code):match('[%w_-]') ~= nil
  end
  for _, block in ipairs(other_characters) do
    if code >= block[1] and code <= block[2] then
      return false
    end
  end
  return true
end

-- The position after the tag that starts at the `#` at `start`, or nil.
local function end_of_tag(text, start)
  local position = start + #text:match('^##?', start)
  local first = position
  while position <= #text and is_tag_character(utf8.codepoint(text, position)) do
    position = utf8.offset(text, 2, position)
  end
  if position == first then
    return nil
  end
  return text:sub(position, position) == '#' and position + 1 or position
end

-- The text without its tags. `at_start` says whether a tag can start at its
-- first character.
local function without_tags(text, at_start)
  local parts = {}
  local kept = 1
  local position = text:find('#', 1, true)
  while position ~= nil do
    local before = text:sub(position - 1, position - 1)
    local after = nil
    if (position == 1 and at_start) or before == '(' or before == '[' then
      after = end_of_tag(text, position)
    end
    if after ~= nil then
      table.insert(parts, text:sub(kept, position - 1))
      kept = after
      position = text:find('#', after, true)
    else
      position = text:find('#', position + 1, true)
    end
  end
  table.insert(parts, text:sub(kept))
  return table.concat(parts)
end

local function is_space(inline)
  return inline == nil or inline.tag == 'Space' or inline.tag == 'SoftBreak' or inline.tag == 'LineBreak'
end

-- Whether the next list of inlines stands after the mark of its element, such
-- as the `*` of `*#text*`, where the editor sees no tag.
local after_mark = false

local function marked(elem)
  after_mark = true
  return elem
end

return {
  {
    -- First, extract our metadata property
    Meta = function (meta)
      local value = meta['zettlr-strip-tags']
      if meta.zettlr and meta.zettlr.strip_tags ~= nil then
        value = meta.zettlr.strip_tags
      end
      strip_tags = value ~= nil and pandoc.utils.stringify(value) == 'true'
      -- The preference is no metadata of the document: a writer that writes
      -- the metadata would write it.
      meta['zettlr-strip-tags'] = nil
      return meta
    end
  },
  {
    -- Each element comes before its content.
    traverse = 'topdown',
    Emph = marked,
    Strong = marked,
    Strikeout = marked,
    Superscript = marked,
    Subscript = marked,
    Underline = marked,
    Quoted = marked,
    Link = function (elem)
      -- The text of `[[#Heading]]` is the heading, no tag.
      if elem.classes:includes('wikilink') then
        return elem, false
      end
    end,
    Inlines = function (inlines)
      local starts = not after_mark
      after_mark = false
      if not strip_tags then
        return nil
      end
      local result = pandoc.Inlines({})
      for index, inline in ipairs(inlines) do
        local previous = inlines[index - 1]
        if inline.tag == 'Str' then
          local text = without_tags(inline.text, is_space(previous) and (index > 1 or starts))
          if text ~= '' then
            result:insert(pandoc.Str(text))
          end
        elseif inline.tag ~= 'Space' or previous == nil or is_space(previous)
          or not is_space(result[#result]) then
          -- The space after a removed tag goes with it, where another space
          -- or the start of the text is before the tag.
          result:insert(inline)
        end
      end
      if #result > 0 and result[#result].tag == 'Space' and not is_space(inlines[#inlines]) then
        result:remove()
      end
      return result
    end,
  }
}
