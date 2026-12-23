#!/usr/bin/env bash
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
output=$(realpath -m "${1:?usage: package-tikz-render.sh OUTPUT_DIRECTORY [LOCAL]}")
mkdir -p "$output"
stage=$(mktemp -d)
trap 'trash "$stage"' EXIT
version=$(node -p 'require("./packages/tikz-render/package.json").version')
external_version=$(node -p 'require("./packages/external-process/package.json").version')
release="https://github.com/dzackgarza/zettlr-pandoc/releases/download/tikz-render-v$version"
for package in external-process tikz-render; do
  mkdir -p "$stage/$package"
  cp -r "packages/$package/src" "packages/$package/package.json" "packages/$package/README.md" LICENSE "$stage/$package/"
done
(cd "$stage/external-process" && bun pm pack --destination "$output" >/dev/null)
dependency="$release/dzack-external-process-$external_version.tgz"
if [ "${2:-}" = LOCAL ]; then
  dependency="file:$output/dzack-external-process-$external_version.tgz"
fi
node -e 'const fs=require("fs"); const [file,url]=process.argv.slice(1); const p=JSON.parse(fs.readFileSync(file)); p.dependencies["@dzack/external-process"]=url; fs.writeFileSync(file,JSON.stringify(p,null,2)+"\n");' "$stage/tikz-render/package.json" "$dependency"
(cd "$stage/tikz-render" && bun pm pack --destination "$output" >/dev/null)
