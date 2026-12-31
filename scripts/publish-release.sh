#!/usr/bin/env bash
set -euo pipefail

ver="${npm_package_version:-$(node -p "require('./package.json').version")}"
tag="v${ver}"
zip_path="release-builds/ampersand-darwin-arm64-${ver}.zip"

if [ ! -f "$zip_path" ]; then
  echo "Error: archive not found at $zip_path (run npm run release:copy first)" >&2
  exit 1
fi

if ! command -v gh >/dev/null 2>&1; then
  echo "Error: gh CLI not found on PATH (try exporting /opt/homebrew/bin:/usr/local/bin)" >&2
  exit 1
fi

gh auth status >/dev/null 2>&1 || {
  echo "Error: gh is not authenticated (run gh auth login)" >&2
  exit 1
}

if gh release view "$tag" >/dev/null 2>&1; then
  echo "Release $tag exists — replacing asset with --clobber..."
  gh release upload "$tag" "$zip_path" --clobber
else
  echo "Creating draft prerelease $tag..."
  gh release create "$tag" "$zip_path" --draft --prerelease --title "$tag" --generate-notes
fi
