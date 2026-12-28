#!/usr/bin/env bash
# Runs the Playwright tests inside the official Playwright image (same browsers, fonts and OS as
# CI). Linux node_modules live in a named Docker volume, so the host node_modules is untouched.
# Usage: ./docker/run.sh [playwright test args]
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

PW_VERSION=$(node -p "require('./package.json').devDependencies['@playwright/test']")
# The Playwright image ships Node 26 without corepack, so install the pinned pnpm with npm.
PNPM_VERSION=$(node -p "require('./package.json').packageManager.split('@')[1].split('+')[0]")

docker run --rm --ipc=host \
  -v "$PWD:/work" \
  -v helsinki-test-tools-node-modules:/work/node_modules \
  -w /work \
  -e CI=true \
  -e PNPM_VERSION="$PNPM_VERSION" \
  -e pnpm_config_store_dir=/work/node_modules/.pnpm-store \
  "mcr.microsoft.com/playwright:v${PW_VERSION}-noble" \
  bash -c 'npm install -g --silent "pnpm@$PNPM_VERSION" && pnpm install --frozen-lockfile --ignore-scripts && pnpm exec playwright test "$@"' \
  -- "$@"
