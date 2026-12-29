bun := "bun"

package_manager := `jq -r .packageManager package.json`
zettlr_agent_tunnel_service := "openai-tunnel-zettlr-pandoc.service"

ai_review_ci_schema_version := "1"
ai_review_ci_profile := "bun"
ai_review_ci_ref := "main"
ai_review_ci_release_channel := "main"
ai_review_ci_workflow_template_version := "1"
ai_review_ci_local_delegation := "global-justfile"
ai_review_ci_default_branch := "develop"

[doc("Show available recipes.")]
[private]
default:
    @just --list

[private]
sync-dependencies:
    {{bun}} x {{package_manager}} install --frozen-lockfile

[doc("Install the repo-owned Hyprland desktop launcher into ~/.local.")]
[private]
install-desktop-launcher:
    bash "{{justfile_directory()}}/scripts/install-desktop-launcher.sh"

[doc("Set the desktop profile's editor and export paths from Pandoc and Neovim.")]
[positional-arguments]
[private]
provision-authoring profile="":
    ./node_modules/.bin/tsx scripts/desktop/provision-authoring.ts "$1"

[doc("Install the repo-owned systemd user service for the Agent API OpenAI MCP tunnel.")]
[private]
install-systemd-tunnel:
    bash "{{justfile_directory()}}/scripts/install-systemd-tunnel.sh"

[doc("Install the system unit that restarts the tunnel after resume (needs sudo).")]
[private]
install-systemd-tunnel-resume:
    sudo install -m 0644 "{{justfile_directory()}}/scripts/systemd/openai-tunnel-zettlr-pandoc-resume@.service" /etc/systemd/system/
    sudo systemctl daemon-reload
    sudo systemctl enable "openai-tunnel-zettlr-pandoc-resume@$(id -un).service"

[doc("Enable the Agent API tunnel service and start it from the installed unit.")]
[private]
start-systemd-tunnel:
    systemctl --user daemon-reload
    systemctl --user enable "{{zettlr_agent_tunnel_service}}"
    systemctl --user restart "{{zettlr_agent_tunnel_service}}"

[doc("Stop and disable the Agent API tunnel service.")]
[private]
stop-systemd-tunnel:
    systemctl --user disable --now "{{zettlr_agent_tunnel_service}}"

[doc("Inspect the tunnel service state.")]
[private]
status-systemd-tunnel:
    systemctl --user status "{{zettlr_agent_tunnel_service}}" --no-pager

[doc("Launch the app in develop mode (webpack dev server + Electron).")]
[private]
launch: sync-dependencies
    ./node_modules/.bin/tsx scripts/desktop/preflight.ts --data-dir=resources/test-cfg
    python3 "{{justfile_directory()}}/scripts/assert-dev-server-stopped.py" --kill
    {{bun}} run start

[doc("Launch the desktop app in develop mode with the normal user configuration.")]
[positional-arguments]
[private]
launch-desktop *files: sync-dependencies
    ./node_modules/.bin/tsx scripts/desktop/preflight.ts "$@"
    python3 "{{justfile_directory()}}/scripts/assert-dev-server-stopped.py" --kill
    "{{justfile_directory()}}/node_modules/.bin/electron-forge" start -- "$@"

[doc("Build and verify a packaged Linux x64 app into out/Zettlr-Pandoc-linux-x64/.")]
[private]
package: sync-dependencies
    python3 "{{justfile_directory()}}/scripts/verify-build.py"

[doc("Bump the app version by level (patch, minor or major) and commit package.json.")]
[private]
bump level:
    #!/usr/bin/env bash
    set -euo pipefail
    cd "{{justfile_directory()}}"
    git diff --quiet -- package.json || { echo "package.json has uncommitted changes" >&2; exit 1; }
    {{bun}} pm version "{{level}}" --no-git-tag-version
    version="$(jq -r .version package.json)"
    if git rev-parse -q --verify "refs/tags/v$version" >/dev/null; then
        echo "Tag v$version already exists (upstream Zettlr owns it); choose another level" >&2
        exit 1
    fi
    git commit -m "chore(release): v$version" -- package.json

[doc("Tag the package.json version and push the tag; the Release workflow builds and publishes the AppImage.")]
[private]
release title:
    #!/usr/bin/env bash
    set -euo pipefail
    cd "{{justfile_directory()}}"
    test -z "$(git status --porcelain)" || { echo "Working tree is not clean" >&2; exit 1; }
    version="$(jq -r .version package.json)"
    git tag -a "v$version" -m "{{title}}"
    git push origin "refs/tags/v$version"

[doc("Build the AppImage and its checksum list into release/ from a clean, verified package of HEAD.")]
[private]
release-assets: package
    #!/usr/bin/env bash
    set -euo pipefail
    cd "{{justfile_directory()}}"
    test -z "$(git status --porcelain)" || { echo "Working tree is not clean" >&2; exit 1; }
    if [ -e release ]; then trash release; fi
    ./node_modules/.bin/electron-builder --linux AppImage --x64 --publish never --prepackaged out/Zettlr-Pandoc-linux-x64
    find release -mindepth 1 -maxdepth 1 ! -name '*.AppImage' -exec trash {} +
    (cd release && sha256sum -- *.AppImage > SHA256SUMS.txt)

[doc("Run the packaged binary (build it first with `just package`).")]
[private]
run-packaged:
    ./node_modules/.bin/tsx scripts/desktop/preflight.ts
    ./out/Zettlr-Pandoc-linux-x64/zettlr-pandoc

[doc("Explicitly prepare dependencies or the current production desktop package.")]
[private]
test-prepare target:
    #!/usr/bin/env bash
    set -euo pipefail
    case {{quote(target)}} in
      dependencies) exec just sync-dependencies ;;
      desktop) exec just _current-package ;;
      *) echo 'Use: just test-prepare dependencies|desktop' >&2; exit 2 ;;
    esac

[doc("Run one literal file or exact full test title with a 60-second process bound and retained output.")]
test-file file test_name="":
    #!/usr/bin/env bash
    set -euo pipefail
    file=$(realpath --relative-to "{{justfile_directory()}}" -- {{quote(file)}})
    case "$file" in
      e2e/desktop/*) exec setpriv --pdeathsig KILL just test-e2e-desktop "$file" {{quote(test_name)}} ;;
      e2e/*) exec setpriv --pdeathsig KILL just test-e2e-file "$file" {{quote(test_name)}} ;;
    esac
    python3 "{{justfile_directory()}}/scripts/assert-dev-server-stopped.py"
    test -x node_modules/.bin/mocha || { echo 'Run: just test-prepare dependencies' >&2; exit 1; }
    args=(--runner mocha --file "$file" --launcher scripts/run-unit-tests.sh --node-import tsx --require ./test/setup.js)
    if [[ -n {{quote(test_name)}} ]]; then args+=(--case {{quote(test_name)}}); fi
    exec ai-test-focus "${args[@]}"

[doc("Run one prepared assembled-app file or exact case in its native isolated lane; no install or build.")]
test-e2e-file file test_name="":
    #!/usr/bin/env bash
    set -euo pipefail
    python3 "{{justfile_directory()}}/scripts/assert-dev-server-stopped.py"
    python3 "{{justfile_directory()}}/scripts/verify-build.py" --verify-only
    args=(--focused --file-limit-seconds 60)
    if [[ -n {{quote(test_name)}} ]]; then args+=(--case {{quote(test_name)}}); fi
    exec setpriv --pdeathsig KILL timeout --kill-after=3s 60s setpriv --pdeathsig KILL just _e2e-run node --import tsx "{{justfile_directory()}}/e2e/support/run-lanes.ts" "${args[@]}" -- {{quote(file)}}

e2e_file_limit_seconds := "180"

e2e_lanes := 'exec setpriv --pdeathsig KILL just _e2e-run node --import tsx "' + justfile_directory() + '/e2e/support/run-lanes.ts" --file-limit-seconds ' + e2e_file_limit_seconds

[doc("Explicitly prepare a package when its verified source or artifact receipt is stale.")]
[private]
_current-package: sync-dependencies
    python3 "{{justfile_directory()}}/scripts/verify-build.py" --if-stale

[private]
_verified-package:
    python3 "{{justfile_directory()}}/scripts/verify-build.py" --verify-only

[doc("Run a command in the environment of an e2e run.")]
[private]
[positional-arguments]
_e2e-run +command:
    #!/usr/bin/env bash
    set -euo pipefail
    setup='ip link set lo up && mount -t tmpfs -o mode=1777 e2e-x11 /tmp/.X11-unix'
    setup="$setup"' && exec unshare --map-user="$0" --map-group="$1" -- "${@:2}"'
    exec setpriv --pdeathsig KILL unshare --user --map-root-user --net --mount -- \
      bash -c "$setup" "$(id -u)" "$(id -g)" "$@"

[doc("Install or upgrade the flowmark and flowmark-lint commands from Flowmark's main branch.")]
[private]
install-flowmark:
    uv tool install --upgrade 'flowmark @ git+https://github.com/dzackgarza/pandoc-flowmark@main'

[doc("Run the focused workspace-reference test suite.")]
[private]
test-references:
    python3 "{{justfile_directory()}}/scripts/assert-dev-server-stopped.py"
    "{{justfile_directory()}}/scripts/run-unit-tests.sh" --no-config --node-option import=tsx --require ./test/setup.js --extension ts --timeout 30000 "test/extract-references.spec.ts" "test/extract-references-subfigures.spec.ts" "test/resolve-references.spec.ts" "test/extract-references-pandoc-oracle.spec.ts" "test/fsal-reference-snapshots.spec.ts" "test/reference-index-overlay.spec.ts" "test/editor-reference-completion.spec.ts" "test/editor-reference-completion-help.spec.ts" "test/reference-fzf-search.spec.ts" "test/reference-search-project-ranking.spec.ts" "test/editor-reference-chips.spec.ts" "test/editor-reference-badges.spec.ts" "test/reference-hover.spec.ts" "test/tab-manager-history.spec.ts" "test/compute-reference-edits.spec.ts" "test/reference-rename-atomicity.spec.ts" "test/show-toast-action.spec.ts" "test/navigation-shortcut-config.spec.ts" "test/project-reference-status.spec.ts" "test/editor-reference-completion-project-status.spec.ts" "test/reference-hover-project-status.spec.ts" "test/export-ordered-inputs.spec.ts" "test/export-quoted-inputs.spec.ts" "test/documents-provider-navigation.spec.ts" "test/preflight-crossref.spec.ts" "test/reference-create-label-confirm.spec.ts" "test/pandoc-quick-reference-lst.spec.ts" "test/pandoc-quick-help-search.spec.ts"

[doc("Run the reference UI suite: the references-provider Electron shell spec (Phase 3b) plus the Chromium probe specs.")]
[private]
test-reference-ui:
    python3 "{{justfile_directory()}}/scripts/assert-dev-server-stopped.py"
    "{{justfile_directory()}}/scripts/run-unit-tests.sh" --no-config --node-option import=tsx --require ./test/setup.js --extension ts --timeout 240000 "test/reference-provider-shell.spec.ts" "test/reference-search-overlay.spec.ts" "test/reference-navigation.spec.ts" "test/reference-create-label.spec.ts" "test/reference-error-surface.spec.ts"

[doc("Run the annotations panel animation performance and layout isolation spec.")]
test-annotations-animation:
    python3 "{{justfile_directory()}}/scripts/assert-dev-server-stopped.py"
    "{{justfile_directory()}}/scripts/run-unit-tests.sh" --no-config --node-option import=tsx --require ./test/setup.js --extension ts --timeout 240000 "test/annotations-panel-animation.spec.ts"

[doc("Cross-repository proof: ordered Project inputs through the companion pandoc-config compile-pandoc-project recipe (issue 1).")]
[private]
test-pandoc-config-integration:
    bash "{{justfile_directory()}}/scripts/test-pandoc-config-integration.sh"

[doc("Run the format and lint services against the installed Flowmark commands.")]
test-flowmark-integration:
    python3 "{{justfile_directory()}}/scripts/assert-dev-server-stopped.py"
    "{{justfile_directory()}}/scripts/run-unit-tests.sh" --no-config --node-option import=tsx --require ./test/setup.js --extension ts --timeout 180000 "test/flowmark-format-integration.ts"

[doc("Run the Zotero operations against the running Zotero, its local-write-api add-on and the Better BibTeX export.")]
test-zotero-integration:
    "{{justfile_directory()}}/scripts/run-unit-tests.sh" --no-config --node-option import=tsx --require ./test/setup.js --extension ts --timeout 240000 "test/zotero-agent-api-integration.ts"

[doc("Run the repository test suite. The guard executes before Mocha can start.")]
[private]
test:
    python3 "{{justfile_directory()}}/scripts/assert-dev-server-stopped.py"
    "{{justfile_directory()}}/scripts/run-unit-tests.sh" --timeout 120000 --inline-diffs

[doc("Run the assembled Electron app against its isolated document workspace.")]
[private]
test-e2e shard="1/1": _verified-package
    python3 "{{justfile_directory()}}/scripts/assert-dev-server-stopped.py"
    @{{e2e_lanes}} --shard {{shard}} e2e/*.spec.ts

# The journeys of the P1 stories of specs/001-fork-delta/spec.md. A push runs these;
# the complete suite runs daily and before a build of installers.
e2e_core := "document-open math-click-to-edit inline-math-background pdf-export html-export-packaged export-item-from-preferences project-export-failure review-diff-composite review-diff-save-gate review-authority-sync quit-with-open-review review-persistence-failure"

[doc("Run the assembled-app journeys of the P1 stories.")]
[private]
test-e2e-core: _verified-package
    python3 "{{justfile_directory()}}/scripts/assert-dev-server-stopped.py"
    @{{e2e_lanes}} {{replace_regex(e2e_core, '([a-z0-9-]+)', 'e2e/$1.spec.ts')}}

[doc("Check the workstation, refresh a stale desktop package, then run the selected desktop tests.")]
[private]
test-e2e-desktop file="" test_name="":
    #!/usr/bin/env bash
    set -euo pipefail
    python3 "{{justfile_directory()}}/scripts/assert-dev-server-stopped.py"
    mkdir -p "$HOME/.cache"
    exec 9>"$HOME/.cache/zettlr-pandoc-launch.lock"
    flock -w 660 9
    direnv exec "$HOME" ./node_modules/.bin/tsx scripts/desktop/preflight.ts
    ZETTLR_LOCAL_PACKAGE=1 python3 "{{justfile_directory()}}/scripts/verify-build.py" --if-stale
    exec 9>&-
    if [[ -z {{quote(file)}} ]]; then exec {{bun}} run test:e2e:desktop; fi
    args=(--runner mocha --file {{quote(file)}} --node-import tsx)
    if [[ -n {{quote(test_name)}} ]]; then args+=(--case {{quote(test_name)}}); fi
    exec ai-test-focus "${args[@]}"

[doc("Run desktop stories on a virtual X server and a headless Wayland compositor (Xvfb, weston), without a desktop session.")]
[positional-arguments]
[private]
test-e2e-desktop-headless +files: _verified-package
    python3 "{{justfile_directory()}}/scripts/assert-dev-server-stopped.py"
    "{{justfile_directory()}}/e2e/support/desktop-story-headless.sh" "$@"

[doc("Git event hooks are installed globally by ai-review-ci via core.hooksPath (`pre-commit` -> this repo's test-commit, `pre-push` -> test-push).")]
[private]
test-commit:
    @ai-review-ci local-check --scope staged

[doc("Check changed-file syntax; complete suites and desktop acceptance run explicitly at their milestone or in CI.")]
[private]
test-push:
    @ai-review-ci local-check --scope push

[private]
test-ci:
    {{bun}} x {{package_manager}} install --frozen-lockfile
    node -e "require('electron')"
    bash "{{justfile_directory()}}/scripts/configure-electron-sandbox-ci.sh" "{{justfile_directory()}}/node_modules/electron/dist"
    @just -f ~/ai-review-ci/justfiles/bun.just -d . test-ci

[doc("The scheduled QC run dispatches this tier: the whole-tree debt audit.")]
[private]
ambient:
    {{bun}} x {{package_manager}} install --frozen-lockfile
    @just -f ~/ai-review-ci/justfiles/bun.just -d . ambient

[private]
setup-ci:
    just --justfile "{{justfile_directory()}}/justfile" install-flowmark
    bash "{{justfile_directory()}}/scripts/setup-ci-toolchain.sh"

[doc("Capture the real editor renderer in an isolated offscreen Electron process.")]
[private]
capture-pandoc-divs output: sync-dependencies
    {{bun}} run "{{justfile_directory()}}/scripts/capture-runner.mjs" pandoc-divs "{{output}}"

[doc("Capture rendered YAML front matter in the production CodeMirror editor.")]
[private]
capture-yaml-frontmatter output: sync-dependencies
    {{bun}} run "{{justfile_directory()}}/scripts/capture-runner.mjs" yaml-frontmatter "{{output}}"

[doc("Capture the widget-indent scenes (issue #15) in isolated offscreen Electron: math widgets on visually indented list lines, plus the blockquote/div regression scenes.")]
[private]
capture-widget-indent output: sync-dependencies
    {{bun}} run "{{justfile_directory()}}/scripts/capture-runner.mjs" widget-indent "{{output}}"

[doc("Capture the TikZ editor scenes (issue #14) in isolated offscreen Electron: inline figures rendered by the REAL toolchain (pandoc + pdflatex + pdf2svg through the shared Pandoc filter), the in-place compile diagnostic, explicit lightbox affordance, and textbook-scale corpus.")]
[private]
capture-tikz output: sync-dependencies
    {{bun}} run "{{justfile_directory()}}/scripts/capture-runner.mjs" tikz "{{output}}"

[doc("Capture and assemble the README demo GIFs (math typing, theorem envs, review workflow): scripted scenes replayed frame by frame in isolated offscreen Electron, then assembled with ffmpeg.")]
[private]
readme-demos output: sync-dependencies
    {{bun}} run "{{justfile_directory()}}/scripts/capture-runner.mjs" readme-demos "{{output}}"
    bash "{{justfile_directory()}}/scripts/build-readme-demos.sh" "{{output}}"

[doc("Capture the real Pandoc quick-reference Vue component in isolated Electron.")]
[private]
capture-pandoc-help output: sync-dependencies
    {{bun}} run "{{justfile_directory()}}/scripts/capture-runner.mjs" pandoc-help "{{output}}"

[doc("Capture the Mod-P reference search overlay in isolated Electron: bundles the probe entry with the production renderer webpack config, drives the real fixture-backed overlay, and writes screenshots plus the probe result JSON.")]
[private]
capture-reference-search output: sync-dependencies
    {{bun}} run "{{justfile_directory()}}/scripts/capture-runner.mjs" reference-search "{{output}}"

[doc("Capture the reference chip presentation in isolated offscreen Electron (issue #1 Phase 4).")]
[private]
capture-reference-chips output: sync-dependencies
    {{bun}} run "{{justfile_directory()}}/scripts/capture-runner.mjs" reference-chips "{{output}}"

[doc("Capture the combined `@` completion popup in isolated offscreen Electron (issue #1, ledger C4): citation entries and typed label entries together, a label option's info panel with its quick-help link, and the disabled another-Project entry (whose inert apply the driver proves).")]
[private]
capture-reference-completion output: sync-dependencies
    {{bun}} run "{{justfile_directory()}}/scripts/capture-runner.mjs" reference-completion "{{output}}"

[doc("Capture the reference hover tooltip presentation in isolated offscreen Electron (issue #1 Phase 4).")]
[private]
capture-reference-hover output: sync-dependencies
    {{bun}} run "{{justfile_directory()}}/scripts/capture-runner.mjs" reference-hover "{{output}}"

[doc("Capture the Phase 5 reference navigation scenes (edit-first reveal, fold + scroll capture state, Mod-click states) in isolated offscreen Electron.")]
[private]
capture-reference-navigation output: sync-dependencies
    {{bun}} run "{{justfile_directory()}}/scripts/capture-runner.mjs" reference-navigation "{{output}}"

[doc("Capture the issue #34 review-diff accept/reject interface in isolated offscreen Electron at desktop and narrow widths, light and dark.")]
[private]
capture-review-diff output: sync-dependencies
    {{bun}} run "{{justfile_directory()}}/scripts/capture-runner.mjs" review-diff "{{output}}"

[doc("Capture M5's four structural-gate scenes (doc-collaboration plan, section 10 names 02/07/08/09): several open targets each carrying an ordinal marker, a point target's hollow marker at its deletion seam, an orphaned target's marker with no span, and overlapping targets collapsed to one marker with a count — light and dark.")]
[private]
capture-editor-annotations output: sync-dependencies
    {{bun}} run "{{justfile_directory()}}/scripts/capture-runner.mjs" editor-annotations "{{output}}"

[doc("Capture the M6 selection-creation composer (plan scene 01-selection-composer, gated against mockup-2-creation-dialog.png) in isolated offscreen Electron: bundles the probe entry with the production renderer webpack config, mounts the REAL AnnotationCreateDialog over a real EditorView, types a real instruction, and screenshots the result.")]
[private]
capture-selection-composer output: sync-dependencies
    {{bun}} run "{{justfile_directory()}}/scripts/capture-runner.mjs" selection-composer "{{output}}"

[doc("The collaboration scenes of the plan's capture suite, in the current design (workspace list in the panel; chunk controls, review bar and the annotation thread inside the editor): 03 a thread opened from its chip, 05 a thread opened from its panel row with a pending linked proposal, 10 a resolved thread shown in the editor, 11 the narrow window, 04 a multi-turn thread with no linked proposal, 06 a partially decided proposal beside the review's remaining chunk controls, the review-inline-controls scenes (light, narrow, dark), and 12 every surface in the dark theme, with the locator states of plan section 3.")]
[private]
capture-annotations-panel output: sync-dependencies
    {{bun}} run "{{justfile_directory()}}/scripts/capture-runner.mjs" annotations-panel "{{output}}"

[doc("M10's gate: assembles the plan's full twelve-scene capture suite (section 10) into ONE output directory, from the three registrations that already own its scenes — capture-editor-annotations (02/07/08/09, light+dark), capture-selection-composer (01), and capture-annotations-panel (03/05/10/11 plus 04/06/12) — rather than inventing a fourth, parallel mechanism.")]
[private]
capture-annotations output="/tmp/zettlr-pandoc-annotations-captures": sync-dependencies
    {{bun}} run "{{justfile_directory()}}/scripts/capture-runner.mjs" editor-annotations "{{output}}"
    {{bun}} run "{{justfile_directory()}}/scripts/capture-runner.mjs" selection-composer "{{output}}"
    {{bun}} run "{{justfile_directory()}}/scripts/capture-runner.mjs" annotations-panel "{{output}}"
    @echo "Twelve-scene capture suite written to {{output}}"

[doc("Capture the real main-window chrome: the assembled app launched through the e2e harness on a workspace whose root is test/fixtures/quarto-book, with the sidebar and the annotation panel visible, in light and dark at 1500 and 1100 px wide.")]
[private]
capture-chrome output="/tmp/zettlr-pandoc-chrome-captures" launch_timeout_ms="180000": _current-package
    python3 "{{justfile_directory()}}/scripts/assert-dev-server-stopped.py"
    xvfb-run -a --server-args="-screen 0 1920x1080x24" node --import tsx "{{justfile_directory()}}/scripts/chrome-capture.ts" "{{output}}" "{{launch_timeout_ms}}"

[doc("Run a real export headlessly (no GUI), via the app's own makeExport with the exact profile list the GUI sees (userData/defaults + custom profiles).")]
[private]
export-headless profile file: sync-dependencies
    node --require "{{justfile_directory()}}/scripts/harness/electron-stub.cjs" --import tsx "{{justfile_directory()}}/scripts/harness/export-run.ts" "{{profile}}" "{{file}}"

[doc("Build observability: run the production package build and PROVE it produced a fresh app.asar built from the current commit.")]
[private]
verify-build: sync-dependencies
    python3 "{{justfile_directory()}}/scripts/verify-build.py"

[doc("Verify current application inputs and exact prepared package bytes without rebuilding.")]
[private]
verify-build-only:
    python3 "{{justfile_directory()}}/scripts/verify-build.py" --verify-only
