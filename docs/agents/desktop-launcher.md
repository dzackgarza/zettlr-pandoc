# The desktop launcher

`scripts/desktop/zettlr-pandoc-boot` builds and starts Zettlr-Pandoc from the
repository behind the installed launcher symlink. It runs in the kitty splash
terminal. The start is ready only when the app reports a completed boot.

## The steps of a start

1. **One start at a time.** The script holds the lock
   `~/.cache/zettlr-pandoc-launch.lock` while it selects the build and writes
   the log of the start. The app does not inherit the lock descriptor.
2. **The profile of the start** is the folder of `--data-dir` (relative to
   the folder of the binary, as `source/main.ts` resolves it for a packaged
   app), else the `userData` folder of Electron:
   `${XDG_CONFIG_HOME:-~/.config}/Zettlr-Pandoc`.
3. **An app already runs** when it holds the single-instance lock of that
   profile. Chromium's ProcessSingleton (`process_singleton_posix.cc`) keeps
   the lock as the symbolic link `SingletonLock -> <hostname>-<pid>`. A link
   of another host or of a process that is gone is a stale lock, which the
   next start takes over. A window of the class `zettlr-pandoc` does not
   decide: an app of another profile has the same class.
4. **A fresh start checks the selected profile first.** The launcher runs
   `scripts/desktop/preflight.ts` under `direnv exec "$HOME"` before macro
   generation, fingerprinting, packaging or starting an existing build.
   The checkout needs the dependencies from `just test-prepare dependencies`
   for this check. See [startup preflight](startup-preflight.md).

   **The MathJax macros are made again** before a start that finds no
   running app: `scripts/desktop/zettlr-pandoc-refresh-macros` runs the
   recipe `generate-math-macros` of `~/.pandoc/justfile`. The recipe runs the
   generator in the project environment of `pandoc-config`
   (`uv run --project`), which holds pylatexenc. The system `python3` does
   not have it. A failed refresh stops the start. Proof:
   `test/desktop-macro-refresh.spec.ts`.
5. **The build.** The packaged build in `out/` has a stamp of the source
   fingerprint that it was built from (`.source-fingerprint`). A stamp equal
   to the fingerprint of the tree means that its current application input
   bytes match the build. Staging and contributor metadata do not change that
   identity: the script starts the binary as
   it is. Another stamp, or no build, starts `just package`, which takes the
   fingerprint before the build and refuses to stamp a build whose inputs
   changed before completion. Packaging runs the pinned Electron package's
   installer. It reuses a matching executable or obtains that release
   before Forge packages the app. The launcher sets `ZETTLR_LOCAL_PACKAGE=1`: the build is a
   local artifact, not a release, and it does not minify the JavaScript of
   the 14 renderer entry points. `just launch-desktop` is the development
   start with hot reload.
6. **The environment.** A desktop entry has no shell environment, and an app
   with an enabled Agent API and no token does not start. The script starts
   the binary under `direnv exec "$HOME"`, so the app gets the variables of
   `~/.envrc`, the one home of the token. The preflight uses the same
   environment. The package build stays outside that invocation of direnv.
   The script stops when `~/.envrc` is absent.
7. **The debug port.** A first start opens `--remote-debugging-port=27413`.
   A start that delivers its arguments to a running app opens no port: the
   running app holds it.

## The wait for the window

- The app is up when its stdout has `[Application] Boot complete.` or
  `[Application] Launch complete.` (`source/main.ts`) and Hyprland shows a
  window of its class. The window alone does not decide: the fatal error
  dialog of Electron has the same class.
- A `hyprctl` failure stops the script with its message. It is not "the app
  is not up yet": a script that waits on it waits until the time limit and
  then names the app as the cause.
- A process probe with signal 0 fails for two causes: the process is gone,
  or the probe was refused (`EPERM`). Only "No such process" means gone; the
  probe runs with `LC_ALL=C`, so that text is not translated. Each other
  answer stops the script.
- The time limit is 300 s for a start without a build and 660 s for a start
  with one. The build has its own limit of 600 s (`BUILD_TIMEOUT_S` of
  `scripts/verify-build.py`), and the wait is longer than it: a splash that
  stops first leaves a build that still works.
- At the time limit the script ends the process group of the start, which
  runs detached. A `just package` that still ran would otherwise start the
  app after the splash closed (2026-08-14: a window that held a removed
  `$HOME`). "No such process" is the one accepted failure of that stop.
- The splash closes when the script returns, so a failure shows the last 20
  lines of the log and waits for a key.

## Proof

- `e2e/desktop/launcher-profile-instance.spec.ts` (D. Zack Garza, GNU GPL v3,
  issue #57) runs a packaged app in a
  separate profile. The default profile lacks QuickTeX and fails preflight.
  A delivery to the running profile reaches the existing process.

- `test/desktop-macro-refresh.spec.ts` runs the macro refresh of a start
  with a home whose `.pandoc` is a local clone of the real one, without a
  virtual environment of the caller.
- `e2e/desktop/installed-launcher-delivery.spec.ts` (#52) is the proof of
  the whole chain: the desktop entry starts `zettlr-pandoc-dev`, which opens
  the splash, which runs `zettlr-pandoc-boot`. A start without a running app
  starts the packaged binary. A start with one starts the packaged binary
  too, and Electron gives its files to the app that holds the profile: the
  boot script does not call `zettlr-pandoc-open-in-running` (read
  2026-12-24), so that path still needs the packaged build. The spec starts each delivery from the
  installed desktop entry through `gio launch`, as a desktop session does.
  - Only `$HOME` is isolated: the spec installs the launcher there and links
    the real `~/.pandoc` and QuickTeX plugin into it and runs
    `just provision-authoring`. `XDG_RUNTIME_DIR` stays, because Wayland
    and Hyprland need it, and a token of the shell of the run does not reach
    the app.
  - Hyprland is global to the session, so the spec needs a live Hyprland
    and no other running Zettlr-Pandoc. It fails at the start without them;
    a simulated start would be no proof of the chain.
  - `gio launch` returns when the whole chain exits, which the boot script
    does after the app booted and its window is up. A boot failure keeps the
    splash open, so the test ends at its time limit; the spec then shows the
    stderr of the chain (a splash that did not open) and the launcher log
    (a failed build or start).
  - A delivered file is the focused document with its bytes; a second
    delivery reaches the same process, and the desktop shows one window.
  - At the end the spec ends the process group of the app, then kills it,
    and fails when the window stays.
  - Prepare the package with `just test-prepare desktop`, then run the explicit
    workstation milestone with `just test-e2e-desktop`. For one case, use
    `just test-file e2e/desktop/installed-launcher-delivery.spec.ts "<full title>"`.
    These test recipes verify the current source and package-byte receipts;
    they never install or package inside the test invocation. This remains a
    workstation milestone, outside hosted CI and checkpoint hooks.

## The hand-off script

`scripts/desktop/zettlr-pandoc-open-in-running [--data-dir=DIR] FILE...`
gives files to the app that holds a profile and returns after the app
answered.

- **The owner of the profile** is the process of the lock
  `SingletonLock -> <hostname>-<pid>` in the profile folder. No lock, a lock
  of another host, or a lock of a process that is gone stops the script with
  "No running Zettlr instance accepted the request".
- **The hand-off process runs the program of the owner** (`/proc/<pid>/exe`).
  A packaged app has its code beside the binary (`resources/app.asar`). A
  plain Electron binary gets the app path of the owner: its first argument
  without a leading dash, relative to the folder that the owner started in.
  So a development instance (`just launch-desktop`) gets the file with no
  packaged build in `out/`, and both processes have the same launch
  protocol (#57).
- The hand-off process starts with `--ozone-platform=wayland`, so it needs a
  Wayland compositor. A headless one is enough.
- Proof: `e2e/desktop/open-file-in-running-instance.spec.ts` (the owner is
  the packaged build) and `e2e/desktop/open-file-in-development-instance.spec.ts`
  (the owner is a development instance; the story runs a copy of the script
  in a folder with no `out/` beside it).

## Desktop stories without a desktop session

`just test-e2e-desktop-headless e2e/desktop/<story>.spec.ts...` runs
stories on a virtual X server (Xvfb) and a headless Wayland compositor
(weston, tested with 13.0.0), each started by
`e2e/support/desktop-story-headless.sh` with a runtime folder of its own.
The two stories of the hand-off script run this way, in a container too
(2026-12-24: 4 passing in 53 s).

A story that reads the windows of Hyprland needs a live Hyprland and does
not run this way: `installed-launcher-delivery` and
`launcher-profile-instance`, the two stories that call `hyprctl`. They are
the proof of `zettlr-pandoc-boot`, which waits for a window through
`hyprctl`.

Hyprland needs a kernel with a DRM device, so a container without one
cannot run these stories (tried 2026-12-24 with Hyprland 0.57.2 from Nix:
`nix-build '<nixpkgs>' -A hyprland`). Its backend library makes its one
allocator from a DRM device. Its headless backend has none, and its nested
backend takes the device from `zwp_linux_dmabuf_v1` of the parent, which a
weston without a GPU does not offer. Both starts stop with
`Cannot open backend: no allocator available`. Check the kernel first:
with `# CONFIG_DRM is not set` in `/proc/config.gz` and no `/dev/dri`
there is nothing to install that helps. A software device (`vkms`) on a
kernel that loads modules was not tried.

So a change of `zettlr-pandoc-boot` or of `zettlr-pandoc-dev` has no proof
in such a container. One change is open for that reason (#57): with a
development instance and no `out/`, a start from the desktop entry still
stops at the packaged binary that is not there, because the boot script
starts that binary and does not call the hand-off script.
