#!/usr/bin/env python3


from __future__ import annotations

import argparse
from collections import deque
import hashlib
import json
import os
import pathlib
import signal
import subprocess
import sys
import tempfile
import threading
import time
from typing import NoReturn
import zipfile

REPO = pathlib.Path(__file__).resolve().parent.parent
ASAR = REPO / "out" / "Zettlr-Pandoc-linux-x64" / "resources" / "app.asar"
BUILD_TIMEOUT_S = 600
BUILD_KILL_GRACE_S = 3
MIN_PLAUSIBLE_ASAR_MB = 10
STAMP = REPO / "out" / "Zettlr-Pandoc-linux-x64" / ".source-fingerprint"
ARTIFACT_DIGEST = STAMP.with_name(".artifact-sha256")
ELECTRON_PACKAGE = REPO / "node_modules" / "electron" / "package.json"
ELECTRON_DIST = REPO / "node_modules" / "electron" / "dist"


def head_short_hash() -> str:
    return subprocess.run(
        ["git", "-C", str(REPO), "rev-parse", "--short", "HEAD"],
        capture_output=True,
        text=True,
        check=True,
    ).stdout.strip()


def source_fingerprint() -> str:
    return subprocess.run(
        [
            str(REPO / "scripts" / "desktop" / "zettlr-pandoc-source-fingerprint"),
            str(REPO),
        ],
        capture_output=True,
        text=True,
        check=True,
    ).stdout.strip()


def artifact_digest() -> str:
    digest = hashlib.sha256()
    for file in sorted(ASAR.parent.parent.rglob("*")):
        if file in (STAMP, ARTIFACT_DIGEST) or not file.is_file():
            continue
        digest.update(str(file.relative_to(ASAR.parent.parent)).encode() + b"\0")
        with file.open("rb") as artifact:
            digest.update(hashlib.file_digest(artifact, "sha256").digest())
    return digest.hexdigest()


def current_artifact() -> bool:
    return (
        ASAR.is_file()
        and (ASAR.parent.parent / "zettlr-pandoc").is_file()
        and STAMP.is_file()
        and ARTIFACT_DIGEST.is_file()
        and ASAR.stat().st_size >= MIN_PLAUSIBLE_ASAR_MB * 1024 * 1024
        and STAMP.read_text().strip() == source_fingerprint()
        and ARTIFACT_DIGEST.read_text().strip() == artifact_digest()
    )


def xdg_cache_home() -> pathlib.Path:

    configured = os.environ.get("XDG_CACHE_HOME")
    if configured is None or configured.strip() == "":
        return pathlib.Path.home() / ".cache"
    return pathlib.Path(configured)


def electron_packager_zip_dir() -> pathlib.Path:

    if not ELECTRON_PACKAGE.is_file():
        fail(f"Electron package manifest is missing: {ELECTRON_PACKAGE}")

    package = json.loads(ELECTRON_PACKAGE.read_text())
    version = package.get("version")
    if not isinstance(version, str) or not version:
        fail(f"could not read an Electron version from {ELECTRON_PACKAGE}")

    installer = ELECTRON_PACKAGE.with_name("install.js")
    result = subprocess.run(["node", str(installer)], cwd=REPO)
    if result.returncode != 0:
        fail(f"Electron {version} installer {installer} exited with status {result.returncode}")

    dist_version_path = ELECTRON_DIST / "version"
    binary = ELECTRON_DIST / "electron"
    if not dist_version_path.is_file() or not binary.is_file():
        fail(
            f"the installed Electron {version} runtime is incomplete at {ELECTRON_DIST}"
        )
    dist_version = dist_version_path.read_text().strip().removeprefix("v")
    if dist_version != version:
        fail(
            f"Electron package/runtime version mismatch: package={version}, dist={dist_version}"
        )

    zip_dir = xdg_cache_home() / "zettlr-pandoc" / "electron-packager"
    zip_path = zip_dir / f"electron-v{version}-linux-x64.zip"

    def valid_cached_zip() -> bool:
        if not zip_path.is_file():
            return False
        try:
            with zipfile.ZipFile(zip_path) as archive:
                return (
                    archive.read("version").decode().strip().removeprefix("v")
                    == version
                    and archive.getinfo("electron").file_size == binary.stat().st_size
                )
        except (OSError, KeyError, zipfile.BadZipFile, UnicodeDecodeError):
            return False

    if valid_cached_zip():
        print(
            f"[verify-build] using cached local Electron {version} runtime: {zip_path}",
            flush=True,
        )
        return zip_dir

    zip_dir.mkdir(parents=True, exist_ok=True)
    staged = zip_path.with_suffix(zip_path.suffix + ".new")
    staged.unlink(missing_ok=True)
    print(
        f"[verify-build] caching installed Electron {version} runtime for Packager (one-time local step)...",
        flush=True,
    )
    try:
        with zipfile.ZipFile(
            staged,
            mode="w",
            compression=zipfile.ZIP_DEFLATED,
            compresslevel=6,
            allowZip64=True,
        ) as archive:
            for source in sorted(ELECTRON_DIST.rglob("*")):
                if source.is_file():
                    archive.write(source, source.relative_to(ELECTRON_DIST).as_posix())

            declaration = ELECTRON_PACKAGE.parent / "electron.d.ts"
            if declaration.is_file():
                archive.write(declaration, "electron.d.ts")
        staged.replace(zip_path)
    except Exception:
        staged.unlink(missing_ok=True)
        raise

    if not valid_cached_zip():
        zip_path.unlink(missing_ok=True)
        fail(f"failed to construct a valid local Electron archive at {zip_path}")
    print(f"[verify-build] cached local Electron runtime: {zip_path}", flush=True)
    return zip_dir


def run_build_streaming(env: dict[str, str]) -> tuple[int, str]:

    started = time.monotonic()
    logs = pathlib.Path(
        subprocess.run(
            ["git", "rev-parse", "--git-path", "ai-review-ci/builds"],
            cwd=REPO,
            capture_output=True,
            text=True,
            check=True,
        ).stdout.strip()
    ).resolve()
    logs.mkdir(parents=True, exist_ok=True)
    output_log = tempfile.NamedTemporaryFile(
        mode="w",
        prefix="package-",
        suffix=".log",
        dir=logs,
        delete=False,
    )
    print(f"[verify-build] Full log: {output_log.name}", flush=True)
    process = subprocess.Popen(
        [
            "timeout",
            f"--kill-after={BUILD_KILL_GRACE_S}s",
            f"{BUILD_TIMEOUT_S}s",
            "bun",
            "run",
            "package:linux-x64",
        ],
        cwd=REPO,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        bufsize=1,
        env=env,
    )
    assert process.stdout is not None
    tail: deque[str] = deque(maxlen=160)

    def pump() -> None:
        for line in process.stdout:
            print(line, end="", flush=True)
            output_log.write(line)
            output_log.flush()
            tail.append(line)

    reader = threading.Thread(target=pump, name="zettlr-package-output", daemon=True)
    reader.start()
    returncode = process.wait()
    reader.join(timeout=2)
    if reader.is_alive():
        fail(
            f"build output stream did not close; retained output: {output_log.name}",
            "".join(tail),
        )
    output_log.write(
        f"\nExit status: {returncode}\nElapsed seconds: {time.monotonic() - started:.2f}\n"
    )
    output_log.close()

    if (
        returncode in (124, 128 + signal.SIGKILL)
        and time.monotonic() - started >= BUILD_TIMEOUT_S
    ):
        fail(
            f"build TIMED OUT after {BUILD_TIMEOUT_S}s; timeout(1) terminated its process group",
            "".join(tail),
        )
    return returncode, "".join(tail)


def exit_cause(returncode: int) -> str:

    if returncode > 128 and returncode - 128 in signal.valid_signals():
        return f"build exited {returncode}: a signal ended it ({signal.Signals(returncode - 128).name})"
    return f"build exited {returncode}"


def fail(msg: str, out: str = "", err: str = "") -> NoReturn:

    if out.strip():
        print("--- build stdout (tail) ---\n" + out[-3000:], file=sys.stderr)
    if err.strip():
        print("--- build stderr (tail) ---\n" + err[-3000:], file=sys.stderr)
    print(f"\n[verify-build] BUILD BROKEN: {msg}\n", file=sys.stderr)
    sys.exit(1)


def asar_contains(needle: str) -> bool:

    return subprocess.run(["grep", "-a", "-q", needle, str(ASAR)]).returncode == 0


def verify_artifact(head: str, build_out: str = "", build_err: str = "") -> None:

    if not ASAR.exists():
        fail(f"app.asar does not exist at {ASAR}", build_out, build_err)

    size_mb = ASAR.stat().st_size // 1024 // 1024
    if size_mb < MIN_PLAUSIBLE_ASAR_MB:
        fail(
            f"app.asar is implausibly small ({size_mb} MB) -- partial/broken build",
            build_out,
            build_err,
        )

    if not asar_contains(head):
        fail(
            f"app.asar does NOT contain the commit {head} -- it was built "
            f"from a different (stale) commit. THIS is the silent-stale-build "
            f"failure that shipped old code.",
            build_out,
            build_err,
        )

    print(f"[verify-build] OK: app.asar is built from {head} and is {size_mb} MB")


def build_and_verify() -> bool:
    local_package = os.environ.get("ZETTLR_LOCAL_PACKAGE") == "1"
    profile = "local unminified package" if local_package else "production build"
    print(f"[verify-build] running {profile} (timeout {BUILD_TIMEOUT_S}s)...")

    fingerprint = source_fingerprint()
    head = head_short_hash()
    electron_zip_dir = electron_packager_zip_dir()
    STAMP.unlink(missing_ok=True)
    ARTIFACT_DIGEST.unlink(missing_ok=True)
    start = time.time_ns()

    with tempfile.TemporaryDirectory(prefix="build-", dir=electron_zip_dir) as staging:
        returncode, build_tail = run_build_streaming(
            {
                **os.environ,
                "CI": "1",
                "TMPDIR": staging,
                "ZETTLR_ELECTRON_ZIP_DIR": str(electron_zip_dir),
            }
        )

    if returncode != 0:
        fail(exit_cause(returncode), build_tail)

    if not ASAR.exists() or ASAR.stat().st_mtime_ns < start:
        fail(
            "build exited 0 but app.asar was NOT (re)written during this build -- "
            "the swallowed-webpack-failure mode",
            build_tail,
        )

    verify_artifact(head, build_tail)
    if source_fingerprint() != fingerprint:
        return False
    ARTIFACT_DIGEST.write_text(artifact_digest() + "\n")
    STAMP.write_text(fingerprint + "\n")
    print(f"[verify-build] wrote source fingerprint to {STAMP}")
    return True


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Prepare and verify the current packaged application."
    )
    parser.add_argument(
        "--verify-only",
        action="store_true",
        help="only verify the existing artifact; do not run a build",
    )
    parser.add_argument(
        "--if-stale",
        action="store_true",
        help="build only when the stamp of the package is not the "
        "fingerprint of the source (an e2e run shares one build)",
    )
    args = parser.parse_args()

    if args.verify_only:
        if not current_artifact():
            fail(
                "missing, changed or stale prepared package; run: just test-prepare desktop"
            )
        print(
            f"[verify-build] {ASAR} matches current application inputs and its verified artifact bytes"
        )
        return
    if args.if_stale and current_artifact():
        print(f"[verify-build] reusing current verified package: {ASAR}")
        return
    if build_and_verify():
        return
    if args.if_stale:
        print("[verify-build] Application inputs changed. Rebuilding once from the new inputs.", flush=True)
        if build_and_verify():
            return
    fail("application inputs changed during preparation; the package was not stamped")


if __name__ == "__main__":
    main()
