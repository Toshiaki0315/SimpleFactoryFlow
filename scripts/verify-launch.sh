#!/bin/bash
# できた .app を起動し、ウィンドウを出して動き続けるかを確かめてから、終わらせる。
# 使い方: scripts/verify-launch.sh [.app の場所]
# 画面にログインした状態で使う。ゲームのウィンドウが数秒だけ出る。
set -uo pipefail

app=${1:-$(dirname "$0")/../target/release/bundle/macos/Simple Factory Flow.app}
binary="$app/Contents/MacOS/simple-factory-flow"
# ウィンドウが出るまで待つ秒数。初めての起動や、遅い CI に合わせて長くする
timeout=${LAUNCH_TIMEOUT:-30}
# ウィンドウが出てから、動き続けるかを見る秒数
stay=5

if [ ! -x "$binary" ]; then
  echo "アプリがありません。先に make app か make dmg を実行してください: $app" >&2
  exit 1
fi

# 起動するのは1つだけなので、動いているジョブがあれば、それがこのアプリ
running() { [ -n "$(jobs -rp)" ]; }

# このアプリのふつうのウィンドウが、画面に出ている
has_window() {
  [ "$(osascript -l JavaScript - "$pid" 2>/dev/null <<'JS'
ObjC.import("CoreGraphics");
function run([pid]) {
  const list = $.CGWindowListCopyWindowInfo($.kCGWindowListOptionOnScreenOnly, $.kCGNullWindowID);
  return ObjC.deepUnwrap(ObjC.castRefToObject(list)).some(
    (window) => window.kCGWindowOwnerPID === Number(pid) && window.kCGWindowLayer === 0,
  );
}
JS
  )" = true ]
}

finish() {
  if running; then
    kill "$pid"
    for _ in {1..25}; do
      running || break
      sleep 0.2
    done
    running && kill -KILL "$pid"
  fi
  wait "$pid" 2>/dev/null
  rm -rf "$home"
}

fail() {
  echo "NG   $1"
  if [ -s "$home/output.log" ]; then
    echo "--- アプリの出力"
    cat "$home/output.log"
  fi
  exit 1
}

# 遊んだ記録に触れないように、一時的なホームで動かす。HOME は記録の、CFFIXED_USER_HOME は WebView の置き場所を決める
home=$(mktemp -d) || exit 1
HOME=$home CFFIXED_USER_HOME=$home "$binary" >"$home/output.log" 2>&1 &
pid=$!
trap finish EXIT
trap 'exit 130' INT TERM

# 終わっていれば、終了コードを添えて失敗にする
expect_running() {
  running && return
  wait "$pid" 2>/dev/null
  fail "起動したアプリが終了した（終了コード $?）"
}

deadline=$((SECONDS + timeout))
until has_window; do
  expect_running
  [ "$SECONDS" -lt "$deadline" ] || fail "${timeout}秒待っても、ウィンドウが出ない"
  sleep 0.5
done
echo "OK   ウィンドウが出る"

sleep "$stay"
expect_running
has_window || fail "${stay}秒後に、ウィンドウがなくなった"
echo "OK   ${stay}秒後も動いている"
