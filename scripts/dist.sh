#!/bin/bash
# 配布する .app と .dmg を作り、渡せる状態かを確かめる。
set -euo pipefail
cd "$(dirname "$0")/.."

# ビルドした人のホームのパスを、実行ファイルに残さない。
# -S は、標準ライブラリに付いているデバッグ用の目印（パスを含む）を入れない指定
export RUSTFLAGS="--remap-path-prefix=$HOME=~ -Clink-arg=-Wl,-S"

npm run tauri build
scripts/verify-bundle.sh
