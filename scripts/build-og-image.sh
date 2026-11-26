#!/usr/bin/env bash
# Renders scripts/og/og-image.html to web/assets/og.png (1200x630) with headless Chrome.
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
OUT="$ROOT_DIR/web/assets/og.png"
"$CHROME" --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=1 \
  --window-size=1200,630 --screenshot="$OUT" "file://$ROOT_DIR/scripts/og/og-image.html" 2>/dev/null
echo "Built: $OUT"
