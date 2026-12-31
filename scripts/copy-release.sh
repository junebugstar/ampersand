#!/usr/bin/env bash
set -euo pipefail

ver="${npm_package_version:-$(node -p "require('./package.json').version")}"
zip_path="out/make/zip/darwin/arm64/ampersand-darwin-arm64-${ver}.zip"

if [ ! -f "$zip_path" ]; then
  echo "Error: archive not found at $zip_path" >&2
  exit 1
fi

mkdir -p release-builds
cp "$zip_path" release-builds/
echo "Copied $zip_path to release-builds/"
