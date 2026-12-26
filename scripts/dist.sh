#!/bin/bash
# 配布する .app と .dmg を作り、渡せる状態かを確かめる。
# 使い方: scripts/dist.sh [app]    app を付けると、.dmg は作らない
set -euo pipefail
cd "$(dirname "$0")/.."

# ビルドした人のホームのパスを、実行ファイルに残さない。
# -S は、標準ライブラリに付いているデバッグ用の目印（パスを含む）を入れない指定
export RUSTFLAGS="--remap-path-prefix=$HOME=~ -Clink-arg=-Wl,-S"

if [ "${1:-}" = app ]; then
  npm run tauri build -- --bundles app
  scripts/verify-bundle.sh --app
else
  npm run tauri build
  scripts/verify-bundle.sh
fi
