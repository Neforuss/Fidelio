#!/usr/bin/env bash
# Builds store-ready packages for both browsers into ./dist.
# The real work is in build.mjs, which runs on Windows too.
set -euo pipefail
cd "$(dirname "$0")"
exec node build.mjs "$@"
