local ZETTLR_TIKZ_RENDER_PROTOCOL = 4
local ZETTLR_TIKZ_FIGURE_JOB = 1
local system = require 'pandoc.system'
local path = require 'pandoc.path'
local home = os.getenv("HOME")

-- `pandoc lua tikzcd.lua` is the job of one figure: TeX can read the template
-- before the text of the figure is there (AGENTS.md, "The figure job").
local figure_job = FORMAT == nil
if figure_job then
  FORMAT = "html"
end

local debug_mode = os.getenv("TIKZCD_DEBUG") == "1"
local function log(msg)
  if debug_mode then
    io.stderr:write("[tikzcd] " .. msg .. "\n")
  end
end

local function starts_with(start, str)
  return str:sub(1, #start) == start
end

local pandoc_dir = os.getenv("PANDOC_DIR") or (home .. "/.pandoc")
local figures_dir = os.getenv("FIGURES_DIR") or (home .. "/.pandoc/figures")
local svg_dir = os.getenv("SVG_DIR") or (figures_dir .. "/rendered")

local lookups_file = os.getenv("TIKZ_INPUT_LOOKUPS_FILE")

local function record_lookup(entry)
  if not lookups_file or lookups_file == "" then
    return
  end
  local file = assert(io.open(lookups_file, "a"))
  file:write(pandoc.json.encode(entry), "\n")
  file:close()
end

local function is_file(candidate)
  local exists = path.exists(candidate, "file")
  record_lookup({ lookup = "file", path = candidate, exists = exists })
  return exists
end

local function read_input_file(full_path)
  local file = io.open(full_path, "r")
  if not file then
    return nil
  end
  local content = file:read("*a")
  file:close()
  record_lookup({ lookup = "read", path = full_path, sha1 = pandoc.sha1(content) })
  return content
end

local function figure_template()
  local template_path = os.getenv("FIGURE_TEMPLATE_FILE")
  if not template_path or template_path == "" then
    template_path = pandoc_dir .. "/templates/standalone-tikz.tex"
  end
  if not path.exists(template_path, "file") then
    error("tikzcd.lua: per-figure template not found at " .. template_path)
  end
  local template_str = system.read_file(template_path)
  return pandoc.template.compile(template_str), template_str
end

-- `tikz.tex` writes this line to its log when it begins to read `figure.tex`.
local FIGURE_BEGINS = "[tikzcd-figure-begins]"

local function emit_figure_compile_error(log_path, figure_body, lines_before)
  if not path.exists(log_path, "file") then
    return
  end
  local log_text = system.read_file(log_path)

  local body_lines = {}
  for line in (figure_body .. "\n"):gmatch("(.-)\n") do
    body_lines[#body_lines + 1] = line
  end

  local log_lines = {}
  for line in (log_text .. "\n"):gmatch("(.-)\n") do
    log_lines[#log_lines + 1] = line
  end
  -- The line number of an error before the figure is that of another file.
  local first = 1
  if lines_before > 0 then
    repeat
      first = first + 1
    until first > #log_lines or log_lines[first - 1] == FIGURE_BEGINS
  end
  for i = first, #log_lines do
    local message = log_lines[i]:match("^!%s*(.+)$")
    if message then
      for j = i + 1, #log_lines do
        local tex_line = log_lines[j]:match("^l%.(%d+)")
        if tex_line then
          local body_line = tonumber(tex_line) - lines_before
          local src = body_lines[body_line]
          if src and src ~= "" then
            io.stderr:write("[tikzcd-figure-error] " .. body_line .. "|" .. message .. "|" .. src .. "\n")
          end
          break
        end
      end
    end
  end

  io.stderr:write("[tikzcd-latex-log-begin]\n")
  io.stderr:write(log_text)
  if not log_text:match("\n$") then
    io.stderr:write("\n")
  end
  io.stderr:write("[tikzcd-latex-log-end]\n")
  return true
end

local function tex_inputs(doc_dir)
  local styles_dir = (os.getenv("FIGURE_STYLES_DIR") or (pandoc_dir .. "/styles")):gsub("/+$", "") .. "//"
  local figures_inputs = (os.getenv("FIGURES_SOURCE_DIR") or (pandoc_dir .. "/figures")):gsub("/+$", "") .. "//"
  if doc_dir and doc_dir ~= "" then
    return doc_dir .. ":" .. styles_dir .. ":" .. figures_inputs .. "::"
  end
  return styles_dir .. ":" .. figures_inputs .. "::"
end

local function run(program, args, environment)
  local function call()
    return system.command(program, args, "")
  end
  local exit, stdout, stderr
  if environment then
    exit, stdout, stderr = system.with_environment(environment, call)
  else
    exit, stdout, stderr = call()
  end
  return exit, stdout .. stderr
end

local LUALATEX_OPTIONS = { "--shell-escape", "-interaction=nonstopmode" }

local function shell_word(text)
  return "'" .. text:gsub("'", "'\\''") .. "'"
end

-- LaTeX takes the commands that belong in a preamble away at
-- `\begin{document}`. Here it does so after the definitions of the document,
-- which `figure.tex` holds.
local KEEP_PREAMBLE_COMMANDS = [[\makeatletter\let\dzgtikz@preamblecmds\@preamblecmds\let\@preamblecmds\@empty]]
  .. [[\gdef\dzgtikz@endpreamble{\gdef\do##1{\global\let##1\@notprerr}\dzgtikz@preamblecmds\global\let\do\noexpand}\makeatother]]
local END_PREAMBLE = [[\csname dzgtikz@endpreamble\endcsname]]

-- Starts TeX on the template. TeX reads it up to the `<>` marker and waits for
-- a line on its standard input. Then it reads `figure.tex`: the definitions,
-- the figure and the rest of the template. This is how tex-fast-recompile
-- (github.com/user202729/tex-fast-recompile, fastrecompile.sty) keeps a
-- preamble loaded. A dumped format (mylatexformat) cannot: it has no Lua state.
-- With `announce`, TEMPLATE_LOADED goes to the standard error of Pandoc when
-- TeX waits, and when it ended before that.
local TEMPLATE_LOADED = "[tikzcd-template-loaded]"

local function start_template(tmp, doc_dir, announce)
  local tikz_doc_template = figure_template()
  local rendered = pandoc.layout.render(pandoc.template.apply(tikz_doc_template, {}))
  local marker_at = rendered:find("<>", 1, true)
  if not marker_at then
    error("tikzcd.lua: per-figure template carries no `<>` source marker (QTikz convention)")
  end
  local head = rendered:sub(1, marker_at - 1)
  local body_at = head:find("\\begin{document}", 1, true)
  if not body_at then
    error("tikzcd.lua: per-figure template carries no \\begin{document} before its `<>` marker")
  end
  local announcement = "echo '" .. TEMPLATE_LOADED .. "' >&3"
  system.write_file(tmp .. "/tikz.tex", table.concat({
    head:sub(1, body_at - 1), KEEP_PREAMBLE_COMMANDS, "\n", head:sub(body_at),
    announce and [[\directlua{os.execute("]] .. announcement .. [[")}]] or "",
    -- TeX reads from a terminal only in mode 3; the figure gets nonstopmode.
    [[\begingroup\interactionmode3\endlinechar-1\read-1to\dzgtikzgo\interactionmode1\endgroup]],
    [[\immediate\write-1{]], FIGURE_BEGINS, "}",
    -- The end of the line ends the name of the file, so it gives no space.
    [[\csname @@input\endcsname "]], tmp, "/figure.tex\"\n",
  }))

  local words = { announce and "exec 3>&2;" or "exec", "lualatex" }
  for _, option in ipairs(LUALATEX_OPTIONS) do
    words[#words + 1] = option
  end
  words[#words + 1] = shell_word("-output-directory=" .. tmp)
  words[#words + 1] = shell_word(tmp .. "/tikz.tex")
  words[#words + 1] = ">" .. shell_word(tmp .. "/lualatex.out") .. " 2>&1"
  if announce then
    words[#words + 1] = "; ended=$?; " .. announcement .. "; exit $ended"
  end
  local environment = system.environment()
  environment.TEXINPUTS = tex_inputs(doc_dir)
  local process = system.with_environment(environment, function()
    return assert(io.popen(table.concat(words, " "), "w"))
  end)

  return {
    tmp = tmp,
    finish = function(definitions, body)
      local before = END_PREAMBLE .. "%\n"
      if definitions ~= "" then
        before = definitions .. "%\n" .. before
      end
      system.write_file(tmp .. "/figure.tex", before .. body .. rendered:sub(marker_at + 2))
      process:write("\n")
      local ended, _, exit = process:close()
      local output = system.read_file(tmp .. "/lualatex.out")
      return not ended and exit or false, output, select(2, before:gsub("\n", "\n"))
    end,
    -- TeX finds the end of its input where it waits, and ends.
    stop = function()
      process:close()
    end,
  }
end

-- `compile(tmp)` makes `tikz.pdf` in `tmp`. It returns the exit code of a
-- failed TeX, the output of TeX, and the lines of its file before `figure_body`.
-- Without a `folder` the files of the compile get a temporary one.
local function compile_and_convert(tmp_prefix, hash, figure_body, compile, folder)
  local svg_path = svg_dir .. "/dzgtikz-" .. hash .. ".svg"
  local pdf_path = svg_dir .. "/dzgtikz-" .. hash .. ".pdf"

  local force_rebuild = os.getenv("TIKZ_FORCE_REBUILD") == "1"
  if path.exists(svg_path, "file") and path.exists(pdf_path, "file") and not force_rebuild then
    return svg_path, pdf_path
  end

  if os.getenv("TIKZ_CACHE_ONLY") == "1" then
    io.stderr:write("[tikzcd-cache-miss] " .. hash .. "\n")
    error("tikzcd.lua: figure not compiled yet: " .. hash)
  end

  system.make_directory(svg_dir, true)

  local function work(tmp)
    local latex_exit, latex_output, lines_before = compile(tmp)
    if latex_exit then
      if not emit_figure_compile_error(tmp .. "/tikz.log", figure_body, lines_before) then
        io.stderr:write("[tikzcd] lualatex failed (exit " .. tostring(latex_exit) .. ") without a TeX log:\n" .. latex_output .. "\n")
      end
      return nil, nil
    end

    local tmp_pdf = tmp .. "/tikz.pdf"
    local tmp_svg = tmp .. "/tikz.svg"
    system.copy(tmp_pdf, pdf_path)
    local conversion_exit, conversion_output = run("pdf2svg", { tmp_pdf, tmp_svg })
    if conversion_exit then
      io.stderr:write("[tikzcd] pdf2svg failed (exit " .. tostring(conversion_exit) .. "):\n" .. conversion_output .. "\n")
      return nil, pdf_path
    end

    local staged_svg = svg_path .. "." .. path.filename(tmp) .. ".new"
    local staged, staging_error = pcall(system.copy, tmp_svg, staged_svg)
    local renamed, rename_error = false, staging_error
    if staged then
      renamed, rename_error = os.rename(staged_svg, svg_path)
    end
    if not renamed then
      os.remove(staged_svg)
      io.stderr:write("[tikzcd] pdf2svg failed (exit 0):\n" .. tostring(rename_error) .. "\n")
      return nil, pdf_path
    end

    return svg_path, pdf_path
  end

  if folder then
    return work(folder)
  end
  return system.with_temporary_directory(tmp_prefix .. "-" .. hash, work)
end

local function existing_file(base_path)
  if is_file(base_path) then return base_path end
  if base_path:match("%.%a+$") then return nil end
  for _, extension in ipairs({ ".tikz", ".tikzcd", ".tex" }) do
    if is_file(base_path .. extension) then return base_path .. extension end
  end
  return nil
end

local function find_input_file(filename, base_dir, figures_dir)
  if path.is_absolute(filename) then
    return existing_file(filename)
  end

  if base_dir and base_dir ~= "" then
    local p = existing_file(path.join({ base_dir, filename }))
    if p then return p end
  end

  if figures_dir and figures_dir ~= "" then
    for _, sub in ipairs({ "", "tikz", "tikzcd" }) do
      local p = existing_file(path.join({ figures_dir, sub, filename }))
      if p then return p end
    end

    local sub_filename = filename:gsub("^tikz/", ""):gsub("^tikzcd/", "")
    for _, parent_name in ipairs({ "tikz", "tikzcd", "" }) do
      local search_root = path.join({ figures_dir, parent_name })
      local is_directory = path.exists(search_root, "directory")
      local entries = is_directory and system.list_directory(search_root) or {}
      record_lookup({
        lookup = "directory",
        path = search_root,
        exists = is_directory,
        entries = table.concat(entries, "/"),
      })
      if is_directory then
        for _, entry in ipairs(entries) do
          local p = existing_file(path.join({ search_root, entry, sub_filename }))
          if p then return p end
        end
      end
    end
  end

  return nil
end

local edit_input = os.getenv("TIKZ_EDIT_INPUT")
if edit_input and FORMAT == "plain" then
  return {{Pandoc = function()
    local document = assert(os.getenv("PANDOC_DOC_PATH"))
    local selected = assert(find_input_file(edit_input, path.directory(document),
      os.getenv("FIGURES_SOURCE_DIR") or (pandoc_dir .. "/figures")),
      "Missing input " .. edit_input .. " from " .. document)
    return pandoc.Pandoc({pandoc.RawBlock("plain", pandoc.json.encode(selected))})
  end}}
end

local ONE_DEFINITION = {
  newcommand = "counted", renewcommand = "counted", providecommand = "counted",
  DeclareRobustCommand = "counted", DeclareMathOperator = "operator",
  DeclarePairedDelimiter = "delimiter", DeclarePairedDelimiterX = "delimiterX",
  NewDocumentCommand = "document", RenewDocumentCommand = "document",
  ProvideDocumentCommand = "document", DeclareDocumentCommand = "document",
  def = "def", gdef = "def", edef = "def", xdef = "def", let = "let",
}
local REPLACES = {
  renewcommand = true, DeclareRobustCommand = true, RenewDocumentCommand = true,
  DeclareDocumentCommand = true, def = true, gdef = true, edef = true, xdef = true, let = true,
}
local ONLY_WHEN_NEW = { providecommand = true, ProvideDocumentCommand = true }

local function without_tex_comments(text)
  local lines = {}
  for line in (text .. "\n"):gmatch("(.-)\n") do
    local from = 1
    while true do
      local at = line:find("%", from, true)
      if not at then break end
      local slashes = #line:sub(1, at - 1):match("\\*$")
      if slashes % 2 == 0 then
        line = line:sub(1, at - 1)
        break
      end
      from = at + 1
    end
    lines[#lines + 1] = line
  end
  return table.concat(lines, "\n")
end

local function definition_end(text, declarer, at)
  local shape = ONE_DEFINITION[declarer]
  if shape == "let" then
    return select(2, text:find("^%s*=?%s*\\%a+", at)) or select(2, text:find("^%s*=?%s*[^%s]", at))
  end
  if shape == "def" then
    local body = text:find("{", at, true)
    return body and select(2, text:find("^%b{}", body))
  end
  local groups = shape == "delimiter" and 2 or shape == "delimiterX" and 3
    or shape == "document" and 2 or 1
  while true do
    local _, option = text:find("^%s*%b[]", at)
    if not option then break end
    at = option + 1
  end
  for _ = 1, groups do
    local _, group = text:find("^%s*%b{}", at)
    if not group then return nil end
    at = group + 1
  end
  return at - 1
end

local function each_definition(text, visit)
  text = without_tex_comments(text)
  local at = 1
  while true do
    local from, to, declarer = text:find("\\(%a+)%*?", at)
    if not from then return end
    at = to + 1
    if ONE_DEFINITION[declarer] then
      local _, name_end, name = text:find("^%s*{%s*\\([%a@]+)%s*}", at)
      if not name then
        _, name_end, name = text:find("^%s*\\([%a@]+)", at)
      end
      local last = name and definition_end(text, declarer, name_end + 1)
      if last then
        visit(name, declarer, text:sub(from, last))
        at = last + 1
      end
    end
  end
end

-- The commands that the document defined before the block that the filter
-- reads now: name -> definition, in the document's order.
local document_commands = {}
local document_command_order = {}

local function collect_definitions(el)
  if el.format ~= "tex" and el.format ~= "latex" then
    return
  end
  each_definition(el.text, function(name, declarer, text)
    local known = document_commands[name]
    if not known then
      document_command_order[#document_command_order + 1] = name
    end
    if not known or REPLACES[declarer] then
      document_commands[name] = { declarer = declarer, text = text }
    end
  end)
end

local function document_definitions_in(source)
  local own = {}
  each_definition(source, function(name) own[name] = true end)
  local used = {}
  local function visit(text)
    for name in text:gmatch("\\([%a@]+)") do
      if document_commands[name] and not used[name] and not own[name] then
        used[name] = true
        visit(document_commands[name].text)
      end
    end
  end
  visit(source)
  local lines = {}
  for _, name in ipairs(document_command_order) do
    if used[name] then
      local definition = document_commands[name]
      if definition.declarer == "renewcommand" or definition.declarer == "RenewDocumentCommand" then
        lines[#lines + 1] = "\\providecommand\\" .. name .. "{}"
      elseif not REPLACES[definition.declarer] and not ONLY_WHEN_NEW[definition.declarer] then
        lines[#lines + 1] = "\\let\\" .. name .. "\\relax"
      end
      lines[#lines + 1] = definition.text
    end
  end
  return table.concat(lines, "\n")
end

local function resolve_inputs(text, base_dir, depth)
  if not depth then depth = 1 end
  if depth > 10 then
    io.stderr:write("[tikzcd-figure-error] 1|Max input depth exceeded (potential circular input)|" .. text:sub(1, 80) .. "\n")
    error("tikzcd.lua: max depth exceeded, potential circular input")
  end

  local figures_dir = os.getenv("FIGURES_SOURCE_DIR") or (pandoc_dir .. "/figures")

  return text:gsub("\\input%s-{(.-)}", function(filename)
    local full_path = find_input_file(filename, base_dir, figures_dir)
    if not full_path then
      io.stderr:write("[tikzcd-figure-error] 1|Input file not found: " .. filename .. "|\\input{" .. filename .. "}\n")
      error("tikzcd.lua: input file not found: '" .. filename .. "'")
    end

    local content = read_input_file(full_path)
    if not content then
      io.stderr:write("[tikzcd-figure-error] 1|Cannot open input file: " .. full_path .. "|\\input{" .. filename .. "}\n")
      error("tikzcd.lua: could not open input file: '" .. full_path .. "'")
    end

    return resolve_inputs(content, path.directory(full_path), depth + 1)
  end)
end

local function figure_input(text)
  local filename = text:match("\\input%s-{%s*(.-)%s*}")
  if not filename then return nil end
  if filename:match("%.tikzcd$") then return "tikzcd" end
  if filename:match("%.tikz$") then return "tikzpic" end
  local doc_dir = (os.getenv("PANDOC_DOC_PATH") or ""):match("(.+)[/\\]") or "."
  local figures_source = os.getenv("FIGURES_SOURCE_DIR") or (pandoc_dir .. "/figures")
  local full_path = find_input_file(filename, doc_dir, figures_source)
  if not full_path then return nil end
  local body = assert(read_input_file(full_path))
  while body:match("^%s*%%") do
    body = body:gsub("^%s*%%[^\n]*", "", 1)
  end
  body = body:gsub("^%s*", "")
  if starts_with("\\begin{tikzcd}", body) then return "tikzcd" end
  if starts_with("\\begin{tikzpicture}", body) then return "tikzpic" end
  return nil
end

local function document_directory()
  return (os.getenv("PANDOC_DOC_PATH") or ""):match("(.+)[/\\]") or "."
end

-- A source that is a whole LaTeX document gets no template.
local function compile_full_document(resolved_source, doc_dir)
  local render_context_hash = os.getenv("TIKZ_RENDER_CONTEXT_HASH") or ""
  local hash = pandoc.sha1(resolved_source .. "\0" .. render_context_hash .. "\0" .. doc_dir)
  return compile_and_convert("tikzfull", hash, resolved_source, function(tmp)
    system.write_file(tmp .. "/tikz.tex", resolved_source)
    local environment = system.environment()
    environment.TEXINPUTS = tex_inputs(doc_dir)
    local options = pandoc.List(LUALATEX_OPTIONS) .. { "-output-directory=" .. tmp, tmp .. "/tikz.tex" }
    local exit, output = run("lualatex", options, environment)
    return exit, output, 0
  end)
end

-- The TeX of a figure job, until a figure takes it.
local waiting

local function compile_tikz(source)
  local centered_input = source:match("^%s*\\begin{center}%s*(\\input%s*{[^{}]+})%s*\\end{center}%s*$")
  if centered_input and figure_input(centered_input) then
    source = centered_input
  end
  local doc_dir = document_directory()
  local resolved_source = resolve_inputs(source, doc_dir)
  if resolved_source:match("\\documentclass") and resolved_source:match("\\begin%s*{document}") then
    return compile_full_document(resolved_source, doc_dir)
  end

  local _, template_str = figure_template()
  local definitions = document_definitions_in(resolved_source)
  local preamble = template_str
  if definitions ~= "" then
    preamble = template_str .. "\0" .. definitions
  end
  local render_context_hash = os.getenv("TIKZ_RENDER_CONTEXT_HASH") or ""
  local hash = pandoc.sha1(resolved_source .. "\0" .. preamble .. "\0" .. render_context_hash .. "\0" .. doc_dir)

  log("compile_tikz: hash=" .. hash .. " source_length=" .. #resolved_source)
  if debug_mode then
    local preview = resolved_source:sub(1, 200):gsub("\n", "\\n")
    log("compile_tikz: source_preview: " .. preview)
  end
  local tex = waiting
  waiting = nil
  return compile_and_convert("tikzcd", hash, resolved_source, function(tmp)
    return (tex or start_template(tmp, doc_dir)).finish(definitions, resolved_source)
  end, tex and tex.tmp)
end

local function compile_tikz_code_block(el)
  local source = el.text
  if el.classes:includes("tikzcd") then
    local svg, pdf = compile_tikz("\\begin{tikzcd}\n" .. source .. "\n\\end{tikzcd}")
    return svg, pdf, true
  end
  local is_document = source:match("\\documentclass") ~= nil
    and source:match("\\begin%s*{document}") ~= nil
  if is_document then
    local doc_dir = document_directory()
    local svg_path, pdf_path = compile_full_document(resolve_inputs(source, doc_dir), doc_dir)
    return svg_path, pdf_path, false
  end

  local svg_path, pdf_path = compile_tikz(source)
  return svg_path, pdf_path, source:match("\\begin%s*{tikzcd}") ~= nil
end

local function make_latex_output(pdf_path, is_tikzcd)
  local base = pdf_path:gsub("%.pdf$", "")
  if is_tikzcd then
    return "\\begin{figure}[H]\n\\centering\n\\includesvg[width=\\columnwidth]{" .. base .. "}\n\\end{figure}"
  else
    return "\\begin{figure}\n\\centering\n\\includesvg[width=\\columnwidth]{" .. base .. "}\n\\end{figure}"
  end
end

local function with_figure_attributes(block, el)
  local classes = el.classes:filter(function(class) return class ~= "tikz" and class ~= "tikzcd" end)
  if el.identifier == "" and #classes == 0 and #el.attributes == 0 then
    return block
  end
  return pandoc.Div({block}, pandoc.Attr(el.identifier, classes, el.attributes))
end

local function namespace_svg_ids(svg_tag, prefix)
  local result = svg_tag:gsub('id="([^"]*)"', 'id="' .. prefix .. '-%1"')
  result = result:gsub('xlink:href="#([^"]*)"', 'xlink:href="#' .. prefix .. '-%1"')
  return result
end

local function svg_markup(svg_path)
  local f = io.open(svg_path, "r")
  assert(f, "tikzcd.lua: SVG file missing after compilation: " .. svg_path)
  local svg_content = f:read("*a")
  f:close()

  local svg_tag = svg_content:match("<svg[^>]*>.-</svg>")
  if not svg_tag then
    svg_tag = svg_content
  end

  local hash = pandoc.sha1(svg_tag):sub(1, 8)
  return namespace_svg_ids(svg_tag, hash)
end

local figures = { traverse = "topdown" }

function figures.Image(el)
  local src = el.src
  if src:match("^%a[%w+.-]*:") or src:match("^//") or not (src:match("%.tikz$") or src:match("%.tikzcd$")) then
    return nil
  end
  src = src:gsub("%%(%x%x)", function(hex) return string.char(tonumber(hex, 16)) end)
  local doc = os.getenv("PANDOC_DOC_PATH") or PANDOC_STATE.input_files[1] or "."
  local file = find_input_file(src, path.directory(doc), os.getenv("FIGURES_SOURCE_DIR") or (pandoc_dir .. "/figures"))
  assert(file, "TikZ image file not found: " .. src)
  local body = resolve_inputs(assert(read_input_file(file)), path.directory(file))
  local svg, pdf = compile_tikz(body)
  assert(svg and pdf, "Could not compile TikZ image: " .. src)
  if FORMAT:match("html") or FORMAT == "revealjs" then
    el.src = "data:image/svg+xml," .. svg_markup(svg):gsub("([^%w%-._~])", function(c) return string.format("%%%02X", c:byte()) end)
  else
    el.src = pdf
  end
  return el
end

local function make_html_output(svg_path, css_class)
  local html = '<div style="text-align:center;">'
    .. '<span class="' .. css_class .. ' pandoc-preview-editable" data-edit-kind="' .. css_class .. '">'
    .. svg_markup(svg_path)
    .. '</span>'
    .. '</div>'
  return pandoc.Para(pandoc.RawInline('html', html))
end

if FORMAT:match 'latex' or FORMAT:match 'pdf' or FORMAT:match 'markdown' then
  function figures.RawBlock(el)
    local is_tikzcd = starts_with('\\begin{tikzcd}', el.text)
    local is_tikzpic = starts_with('\\begin{tikzpicture}', el.text)
    local is_tikz = figure_input(el.text)
    if not is_tikzcd and not is_tikzpic and not is_tikz then
      collect_definitions(el)
      return el
    end

    local is_cd = is_tikzcd or is_tikz == "tikzcd"
    log("RawBlock: processing " .. (is_cd and "tikzcd" or "tikzpicture") .. " block, length=" .. #el.text)
    local _, pdf_path = compile_tikz(el.text)
    if not pdf_path then
      log("RawBlock: compilation FAILED for block")
      assert(pdf_path, "tikzcd.lua: compilation failed for tikz block")
    end
    log("RawBlock: compiled to " .. pdf_path)

    el.text = make_latex_output(pdf_path, is_cd)
    return el
  end

  function figures.Para(el)
    if #el.content == 1 and el.content[1].t == 'RawInline' then
      local inline = el.content[1]
      if inline.format == 'tex' or inline.format == 'latex' then
        local raw = pandoc.RawBlock(inline.format, inline.text)
        local processed = figures.RawBlock(raw)
        if processed ~= raw then
          return processed
        end
      end
    end
    return el
  end

  function figures.CodeBlock(el)
    if not (el.classes:includes("tikz") or el.classes:includes("tikzcd")) then
      return el
    end

    local _, pdf_path, is_tikzcd = compile_tikz_code_block(el)
    assert(pdf_path, "tikzcd.lua: compilation failed for tikz code block")

    return with_figure_attributes(pandoc.RawBlock('latex', make_latex_output(pdf_path, is_tikzcd)), el)
  end

  function figures.RawInline(el)
    collect_definitions(el)
    return el
  end
end

if FORMAT:match 'html' then
  function figures.RawBlock(el)
    local is_tikzcd = starts_with('\\begin{tikzcd}', el.text)
    local is_tikzpic = starts_with('\\begin{tikzpicture}', el.text)
    local is_pdftex = el.text:match("\\input%s-{(.-%.pdf_tex)}")
    local is_tikz = figure_input(el.text)
    if not is_tikzcd and not is_tikzpic and not is_pdftex and not is_tikz then
      collect_definitions(el)
      return el
    end

    log("RawBlock (html): processing tikz/pdftex block, length=" .. #el.text)
    local svg_path, _ = compile_tikz(el.text)
    if not svg_path then
      return el
    end
    log("RawBlock (html): compiled to " .. svg_path)

    local css_class = "tikzcd"
    if is_pdftex then
      css_class = "pdftex"
    elseif is_tikz then
      css_class = is_tikz
    elseif not is_tikzcd then
      css_class = "tikzpic"
    end

    return make_html_output(svg_path, css_class)
  end

  function figures.Para(el)
    if #el.content == 1 and el.content[1].t == 'RawInline' then
      local inline = el.content[1]
      if inline.format == 'tex' or inline.format == 'latex' then
        local raw = pandoc.RawBlock(inline.format, inline.text)
        local processed = figures.RawBlock(raw)
        if processed ~= raw then
          return processed
        end
      end
    end
    return el
  end

  function figures.RawInline(el)
    if not (el.format == 'tex' or el.format == 'latex') or not starts_with('\\dynkin', el.text) then
      collect_definitions(el)
      return el
    end
    local svg_path, _ = compile_tikz(el.text)
    assert(svg_path, "tikzcd.lua: compilation failed for inline Dynkin diagram")
    return pandoc.RawInline('html', '<span class="dynkin">' .. svg_markup(svg_path) .. '</span>')
  end

  function figures.CodeBlock(el)
    if not (el.classes:includes("tikz") or el.classes:includes("tikzcd")) then
      return el
    end

    log("CodeBlock (html): processing tikz code block, length=" .. #el.text)
    local svg_path, _ = compile_tikz_code_block(el)
    if not svg_path then
      log("CodeBlock (html): compilation FAILED")
      assert(svg_path, "tikzcd.lua: compilation failed for tikz code block")
    end
    log("CodeBlock (html): compiled to " .. svg_path)

    return with_figure_attributes(make_html_output(svg_path, "tikzcode"), el)
  end
end

if figure_job then
  local html = system.with_temporary_directory("tikz-job", function(tmp)
    if os.getenv("TIKZ_PRELOAD") == "1" then
      waiting = start_template(tmp, document_directory(), true)
    end
    local document = pandoc.read(io.read("a"), "markdown")
    local done, result = pcall(function()
      return pandoc.write(document:walk(figures), "html")
    end)
    if waiting then
      waiting.stop()
    end
    return done and result or error(result, 0)
  end)
  io.write(html, "\n")
end

return { figures }
