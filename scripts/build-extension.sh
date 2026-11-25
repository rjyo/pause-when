#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
EXT_DIR="$ROOT_DIR/extension"
DIST_DIR="$ROOT_DIR/dist"

VERSION="$(node -p "require('$EXT_DIR/manifest.json').version")"
OUT_FILE="$DIST_DIR/pause-extension-v${VERSION}.zip"

mkdir -p "$DIST_DIR"
rm -f "$OUT_FILE"

(
  cd "$EXT_DIR"
  zip -r "$OUT_FILE" . -x "*.DS_Store" -x "__MACOSX/*" -x "icons/icon.svg"
)

echo "Built: $OUT_FILE"
ls -lh "$OUT_FILE"
