#!/bin/bash
# 配布物（.app と .dmg）が、開発環境のない Mac に渡せる状態かを確かめる。
# 使い方: scripts/verify-bundle.sh [--app] [bundle のフォルダ]    --app を付けると、.dmg は調べない
set -uo pipefail
cd "$(dirname "$0")/.."

app_only=
if [ "${1:-}" = --app ]; then
  app_only=1
  shift
fi
bundle=${1:-target/release/bundle}
app="$bundle/macos/Simple Factory Flow.app"
binary="$app/Contents/MacOS/simple-factory-flow"
resources="$app/Contents/Resources"
version=$(node -p 'require("./package.json").version')
dmg="$bundle/dmg/Simple Factory Flow_${version}_aarch64.dmg"
failed=0

# 結果を1行で出す。check <項目> <コマンド...>
check() {
  local name=$1
  shift
  if "$@" >/dev/null 2>&1; then
    echo "OK   $name"
  else
    echo "NG   $name"
    failed=1
  fi
}

same() { [ "$1" = "$2" ]; }
info() { plutil -extract "$1" raw "$app/Contents/Info.plist" 2>/dev/null; }
minimum_os() { otool -l "$binary" | awk '/LC_BUILD_VERSION/ { found = 1 } found && $1 == "minos" { print $2; exit }'; }
only_system_libraries() {
  local libraries
  libraries=$(otool -L "$binary" | tail -n +2 | awk '{ print $1 }')
  [ -n "$libraries" ] && ! grep -qvE '^(/usr/lib/|/System/Library/)' <<<"$libraries"
}
has_no_home_path() { [ -r "$binary" ] && ! LC_ALL=C grep -qaF "$HOME/" "$binary"; }
# 実行ファイルに入るすべての部品の名前と版が、表示の中にある
lists_every_dependency() {
  node scripts/licenses.mjs --list | while read -r dependency; do
    grep -qxF "$dependency" "$resources/THIRD_PARTY_LICENSES.txt" || exit 1
  done
}

if [ ! -d "$app" ]; then
  echo "アプリがありません。先に make app か make dmg を実行してください: $app" >&2
  exit 1
fi
if [ -z "$app_only" ] && [ ! -f "$dmg" ]; then
  echo ".dmg がありません。先に make dmg を実行してください: $dmg" >&2
  exit 1
fi

check "Apple シリコン用" same "$(lipo -archs "$binary")" arm64
check "macOS 13.0 から動く" same "$(minimum_os) $(info LSMinimumSystemVersion)" "13.0 13.0"
check "全体に署名があり、中身と一致する" codesign --verify --deep --strict "$app"
check "macOS にあるライブラリだけを使う" only_system_libraries
check "名前" same "$(info CFBundleDisplayName)" "Simple Factory Flow"
check "識別子" same "$(info CFBundleIdentifier)" com.toshiaki0315.simplefactoryflow
check "版が package.json と同じ" same "$(info CFBundleShortVersionString)" "$version"
check "著作権表示" grep -q "Toshiaki Nomura" <<<"$(info NSHumanReadableCopyright)"
check "分類がパズルゲーム" same "$(info LSApplicationCategoryType)" public.app-category.puzzle-games
check "アイコンがリポジトリのものと同じ" cmp "$resources/icon.icns" src-tauri/icons/icon.icns
check "アプリ自身のライセンス" cmp "$resources/LICENSE.txt" LICENSE
check "使っている部品のライセンス" lists_every_dependency
check "ビルドした人のホームのパスが残っていない" has_no_home_path

[ -n "$app_only" ] && exit "$failed"

volume=$(mktemp -d)
check ".dmg を開ける" hdiutil attach "$dmg" -nobrowse -readonly -mountpoint "$volume"
check ".dmg の中のアプリが同じもの" diff -r "$volume/Simple Factory Flow.app" "$app"
check ".dmg に「アプリケーション」へのリンクがある" same "$(readlink "$volume/Applications")" /Applications
hdiutil detach "$volume" >/dev/null 2>&1
rmdir "$volume"

exit "$failed"
