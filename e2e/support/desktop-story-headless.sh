#!/usr/bin/env bash
# Runs desktop stories (e2e/desktop) without a desktop session.
#
# A story of the hand-off needs two displays: the app of the harness draws on
# an X display (--ozone-platform=x11), and the process that a launcher script
# starts draws on a Wayland compositor (--ozone-platform=wayland). This script
# starts a virtual X server (Xvfb) and a headless Wayland compositor (weston,
# tested with 13.0.0) with a runtime folder of their own, runs the stories,
# and ends both.
#
# A story that reads the windows of Hyprland (hyprctl) needs a live Hyprland
# and does not run here.
set -euo pipefail

if (( $# == 0 )); then
  printf 'Usage: %s e2e/desktop/STORY.spec.ts...\n' "${0##*/}" >&2
  exit 2
fi

for required_command in Xvfb weston mktemp; do
  if ! command -v "$required_command" >/dev/null 2>&1; then
    printf 'Required command is unavailable: %s\n' "$required_command" >&2
    exit 1
  fi
done

repo=$(cd -- "$(dirname -- "$(readlink -f -- "${BASH_SOURCE[0]}")")/../.." && pwd -P)

XDG_RUNTIME_DIR=$(mktemp -d "${TMPDIR:-/tmp}/zettlr-desktop-story-XXXXXX")
export XDG_RUNTIME_DIR
chmod 700 "$XDG_RUNTIME_DIR"

Xvfb -displayfd 3 -screen 0 1600x1000x24 -nolisten tcp \
  3>"$XDG_RUNTIME_DIR/display" >"$XDG_RUNTIME_DIR/xvfb.log" 2>&1 &
xvfb=$!
weston --backend=headless --socket=zettlr-story --width=1600 --height=1000 \
  >"$XDG_RUNTIME_DIR/weston.log" 2>&1 &
weston=$!

finish() {
  kill "$xvfb" "$weston" 2>/dev/null || true
  wait "$xvfb" "$weston" 2>/dev/null || true
  rm -rf -- "$XDG_RUNTIME_DIR"
}
trap finish EXIT

deadline=$(( SECONDS + 20 ))
until [[ -s "$XDG_RUNTIME_DIR/display" && -S "$XDG_RUNTIME_DIR/zettlr-story" ]]; do
  for server in "$xvfb" "$weston"; do
    if ! kill -0 "$server" 2>/dev/null; then
      printf 'A display server of the run ended at its start:\n' >&2
      cat "$XDG_RUNTIME_DIR/xvfb.log" "$XDG_RUNTIME_DIR/weston.log" >&2
      exit 1
    fi
  done
  if (( SECONDS >= deadline )); then
    printf 'The display servers of the run did not start within 20 s:\n' >&2
    cat "$XDG_RUNTIME_DIR/xvfb.log" "$XDG_RUNTIME_DIR/weston.log" >&2
    exit 1
  fi
  sleep 0.1
done

DISPLAY=":$(<"$XDG_RUNTIME_DIR/display")"
export DISPLAY
export WAYLAND_DISPLAY=zettlr-story

cd -- "$repo"
node_modules/.bin/mocha --no-config --node-option import=tsx --timeout 90000 --exit "$@"
