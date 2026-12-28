#!/bin/bash
# ゲームのルールを WebAssembly に変換し、target/web/ に置く。
set -euo pipefail
cd "$(dirname "$0")/.."

readonly TARGET=wasm32-unknown-unknown

if ! command -v wasm-bindgen > /dev/null; then
  version=$(awk '/^name = "wasm-bindgen"$/ { getline; gsub(/version = |"/, ""); print }' Cargo.lock)
  echo "変換の道具 wasm-bindgen ${version} がありません。README の「Web 版」を見て入れてください" >&2
  exit 1
fi

# 実行ファイルに、ビルドした人のホームのパスを残さない
export RUSTFLAGS="--remap-path-prefix=$HOME=~"
cargo build --locked --release --package factory-web --target "$TARGET"
# 版が違えば、必要な版を示して失敗する
wasm-bindgen --target web --out-dir target/web "target/$TARGET/release/factory_web.wasm"
