# Simple Factory Flow

工場の4工程（仕入れ → 生産 → 梱包 → 出荷）を線でつなぐ、ミニマルな物流パズルです。滞留を防ぎながら、目標の出荷数を目指します。

> **状態：開発中。** macOS アプリ本体（Tauri v2 / Rust / TypeScript）は、空のウィンドウが開く段階です。遊べるのは、挙動を確かめるための JavaScript 版プロトタイプです。

## プロトタイプで遊ぶ
`prototype/index.html` をブラウザで開きます。インストールは不要です。

| 操作 | 方法 |
|---|---|
| 接続 | ノードから次の工程のノードへドラッグ |
| 撤去 | ライン上で右クリック（2本指クリック）、または Shift+クリック |
| 一時停止／再開 | Space |

- **クリア**：目標の出荷数に達する
- **ゲームオーバー**：保管上限に達した滞留が25秒続く

## 開発に必要なもの
- macOS 13 以降、Xcode Command Line Tools（`xcode-select --install`）
- Rust stable（rustup）、`llvm-tools-preview`、`cargo-llvm-cov`
- Node.js 24（25 は Vitest 5 の対応範囲外）

```bash
rustup component add llvm-tools-preview
cargo install cargo-llvm-cov
```

## アプリを起動する
```bash
npm install
npm run tauri dev
```

変更したら、テスト・静的検査・カバレッジをまとめて確認します。
```bash
npm run check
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
| `data/` | ゲームの数値とステージ（正） |
| `prototype/` | JavaScript 版プロトタイプと難易度シミュレーション |

## はじめかた
### 1. 最初のコミット
展開した `SimpleFactoryFlow` フォルダで実行します。
```bash
git init -b main
git add .
git commit -m "docs: 仕様と開発ルール、プロトタイプを追加"
git remote add origin git@github.com:Toshiaki0315/SimpleFactoryFlow.git
git push -u origin main
```

### 2. Claude Code への最初の指示
```text
CLAUDE.md、TASKS.md、docs/ の資料を読んでください。
読み終えたら、仕様の矛盾や不明点があれば質問してください。
なければ TASKS.md の 0-1 の進め方を示し、私の確認後に作業を始めてください。
```
