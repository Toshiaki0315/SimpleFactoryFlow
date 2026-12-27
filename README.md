# Simple Factory Flow

工場の工程（仕入れ → 生産 → 梱包 → 出荷）を線でつなぐ、ミニマルな物流パズルです。滞留を防ぎながら、目標の出荷数を目指します。

> **状態：開発中。** 3つのステージを最後まで遊べます。難しさは、試遊の結果で変わることがあります。

## 遊ぶ
必要なもの：macOS 13 以降、Apple シリコン（M1 以降）の Mac。通信はしません。

### インストール
1. `.dmg` を開き、`Simple Factory Flow` を「アプリケーション」フォルダへドラッグする
2. アプリを開く。初回は「開発元を検証できない」などの警告が出るので、開かずに閉じる
3. 「システム設定」→「プライバシーとセキュリティ」を下へスクロールし、「このまま開く」を押す
4. もう一度出る警告で「開く」を選ぶ。次からは、ふつうに開ける

警告が出るのは、Apple の審査（公証）を受けていないためです。信頼できる人から受け取った `.dmg` だけを、この手順で開いてください。手順の詳細は [Apple の説明](https://support.apple.com/ja-jp/102445) にあります。

### 遊び方
仕入れ → 生産 → 梱包 → 出荷の順に線でつなぎ、物資を流します。難易度は、ステージを選ぶ画面で「易」と「難」から選べます。「難」では、生産のあとに「組立」が入り、5工程になります。

| 操作 | 方法 |
|---|---|
| 接続 | 工程から次の工程へドラッグ |
| 撤去 | 線の上で右クリック（2本指クリック）、または Shift+クリック |
| 一時停止／再開 | Space |
| 速度の変更 | 1 / 2 キー、または画面のボタン |
| ドラッグの取り消し | Esc |

- **クリア**：目標の出荷数に達する
- **ゲームオーバー**：どこかの工程で、保管上限に達した滞留が25秒続く

記録は `~/Library/Application Support/com.toshiaki0315.simplefactoryflow/records.json` に残ります。消すと、記録と初回の案内が最初の状態に戻ります。

## 開発に必要なもの
- macOS 13 以降、Xcode Command Line Tools（`xcode-select --install`）
- rustup。Rust は `rust-toolchain.toml` に書いた版が、初めて使うときに自動で入る
- `cargo-llvm-cov`
- Node.js 24（25 は Vitest 5 の対応範囲外）

```bash
cargo install cargo-llvm-cov
```

## アプリを起動する
```bash
make dev
```
初めてのときは、npm の部品も入れます。`make` だけを実行すると、コマンドの一覧が出ます。

変更したら、テスト・静的検査・カバレッジをまとめて確認します。
```bash
npm run check
```

## 配布用のアプリを作る
| コマンド | できるもの | 場所 |
|---|---|---|
| `make app` | `.app` だけ | `target/release/bundle/macos/` |
| `make dmg` | 配布用の `.dmg` と `.app` | `target/release/bundle/dmg/` |

どちらも、作ったあとに署名、必要な macOS、部品のライセンス表示などを検査します。検査だけをやり直すときは `scripts/verify-bundle.sh` を使います（`.app` だけなら `--app` を付ける）。`scripts/verify-launch.sh` を使うと、できた `.app` を数秒だけ起動して、ウィンドウが出るかも確かめられます。遊んだ記録には触れません。

アイコンの元は `src-tauri/icons/icon.svg` です。変えたら、次のコマンドで作り直し、`src-tauri/icons/` にある5つのファイルだけを置き換えます。
```bash
npm run tauri icon src-tauri/icons/icon.svg -- -o target/icons
```

## 資料
| ファイル | 内容 |
|---|---|
| `CLAUDE.md` | Claude Code の開発ルール |
| `TASKS.md` | 開発計画と完了条件 |
| `docs/specification.md` | ゲーム仕様（正） |
| `docs/branching.md` | 分岐の詳細 |
| `docs/architecture.md` | 設計 |
| `docs/testing.md` | テスト方針 |
| `docs/decisions.md` | 決定の記録と未決定の項目 |
| `data/` | ゲームの数値とステージ（正）。`hard-` の付くものは、難易度「難」のもの |
| `prototype/` | JavaScript 版プロトタイプと難易度シミュレーション（「易」だけ） |

## プロトタイプ
`prototype/index.html` をブラウザで開くと、挙動を確かめるための JavaScript 版で遊べます。インストールは不要です。

## ライセンス
[MIT](LICENSE)。アプリに入っている部品のライセンスは、アプリの中の `Contents/Resources/THIRD_PARTY_LICENSES.txt` と `RUST_LIBRARY_LICENSES.html` にあります。
