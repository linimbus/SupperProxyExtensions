#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

VERSION=$(python3 -c "import json; print(json.load(open('manifest.json'))['version'])")
OUT="dist/supperproxy-${VERSION}.zip"

mkdir -p dist
rm -f "$OUT"

zip -r "$OUT" \
  manifest.json \
  background.js \
  popup.html \
  popup.js \
  options.html \
  options.js \
  rule-set.html \
  rule-set.js \
  lib \
  _locales \
  css \
  icons \
  examples \
  README.md \
  README_zh.md \
  -x '*.DS_Store' > /dev/null

echo "已生成 $OUT"
