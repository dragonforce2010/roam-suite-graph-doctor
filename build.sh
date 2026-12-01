#!/usr/bin/env bash
# Roam Depot runs this on ubuntu-24.04 before looking for extension.js.
set -euo pipefail
cd "$(dirname "$0")/source"
npm ci --no-audit --no-fund
node scripts/build.mjs graph-doctor
cp dist/graph-doctor/extension.js dist/graph-doctor/extension.css ..
