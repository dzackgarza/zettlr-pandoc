#!/usr/bin/env bash
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
output=$(realpath -m "${1:?usage: package-tikz-render.sh OUTPUT_DIRECTORY [LOCAL]}")
mkdir -p "$output"
stage=$(mktemp -d)
trap 'trash "$stage"' EXIT
version=$(node -p 'require("./packages/tikz-render/package.json").version')
location="https://github.com/dzackgarza/zettlr-pandoc/releases/download/tikz-render-v$version"
if [ "${2:-}" = LOCAL ]; then
  location="file:$output"
fi
for package in external-process pandoc-editor tikz-render; do
  mkdir -p "$stage/$package"
  cp -r "packages/$package/src" "packages/$package/package.json" "packages/$package/README.md" LICENSE "$stage/$package/"
done
for package in external-process pandoc-editor; do
  package_version=$(node -p "require('./packages/$package/package.json').version")
  node -e 'const fs=require("fs"); const [file,name,url]=process.argv.slice(1); const p=JSON.parse(fs.readFileSync(file)); p.dependencies[name]=url; fs.writeFileSync(file,JSON.stringify(p,null,2)+"\n");' "$stage/tikz-render/package.json" "@dzack/$package" "$location/dzack-$package-$package_version.tgz"
done
for package in external-process pandoc-editor tikz-render; do
  (cd "$stage/$package" && bun pm pack --destination "$output" >/dev/null)
done
