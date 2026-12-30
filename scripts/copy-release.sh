#!/usr/bin/env bash
set -euo pipefail

mkdir -p release-builds
zip_path="out/make/zip/darwin/arm64/ampersand-darwin-arm64-${npm_package_version:-1.0.0}.zip"

if [ -f "$zip_path" ]; then
  cp "$zip_path" release-builds/
  echo "Copied $zip_path to release-builds/"
else
  echo "Skipping copy: $zip_path not found"
fi
