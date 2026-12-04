#!/usr/bin/env bash
set -euo pipefail

scratch=$(mktemp -d source/types/agent-api-types.XXXXXX)
trap 'rm -rf -- "$scratch"' EXIT
openapi-typescript source/app/service-providers/agent-api/openapi.yaml -o "$scratch/agent-api.ts"
bun x --package @biomejs/biome biome check --config-path "$HOME/ai-review-ci/tool-configs/biome.json" --write "$scratch/agent-api.ts"
mv -- "$scratch/agent-api.ts" source/types/generated/agent-api.ts
