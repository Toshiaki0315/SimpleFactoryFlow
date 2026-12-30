# CLAUDE.md — Simple Factory Flow 開発ガイド

## 最優先ルール
1. **Claude Code とのやりとりは必ず日本語で行う。** 回答、質問、計画、進捗報告、レビュー、コミットメッセージ、PR の説明、コードコメント、テスト名、ドキュメントをすべて日本語で書く。識別子（変数名・関数名・型名）とコマンドは英語のままでよい。
2. **TDD で開発する。** 失敗するテストを先に書き、失敗を確認してから実装する。
3. **カバレッジは Rust・TypeScript それぞれ 80% 以上を保つ。** 下回った状態で作業を完了にしない。

## プロジェクト概要
工場の工程（仕入れ → 生産 → 梱包 → 出荷。難易度「難」は、生産のあとに「組立」が入る）を線でつなぐ、ミニマルな物流パズル。macOS 向けデスクトップアプリと、パソコンのブラウザで動く Web 版がある（指でも操作できるが、画面の配置はパソコン向け）。
- **クリア**：出荷数がステージの目標に達する
- **ゲームオーバー**：どこかのノードで、保管上限に達した滞留が規定時間（25秒）続く
- 制限時間はない

## 技術スタック
| 項目 | 採用 |
|---|---|
| 対象 | macOS（アプリ）と、パソコンのブラウザ（Web 版。Tauri は使わず、`crates/core` を WebAssembly に変換する） |
| フレームワーク | **Tauri v2**（v3 の alpha 版は使わない） |
| ゲームロジック・保存 | Rust（stable） |
| 画面・入力 | TypeScript（strict）+ Vite + Canvas 2D。UI フレームワークは使わない |
| テスト | `cargo test`、Vitest |
| カバレッジ | `cargo-llvm-cov`、`@vitest/coverage-v8` |

依存を追加するときは `tauri = "2"`、`@tauri-apps/api@^2`、`@tauri-apps/cli@^2` のようにメジャーバージョンを固定する。`@latest` や `cargo add tauri` の結果が v2 か必ず確認する。

## 資料と優先順位
食い違いがあれば上を正とし、下を直す。判断がつかなければ実装せず質問する。
1. `docs/specification.md` — ゲーム仕様
2. `data/balance.json`、`data/stages.json` — 数値の唯一の正
3. `docs/branching.md` — 分岐の詳細
4. `docs/architecture.md`、`docs/testing.md` — 設計とテスト方針
5. `prototype/` — 新仕様で動く JavaScript 版。挙動の参考で、製品コードではない

`docs/decisions.md` に決定の経緯、`TASKS.md` に作業順がある。
`docs/images/` は雰囲気の参考のみ。画像にある同工程どうしの接続や分岐器は仕様にない。

## 守るべき設計原則
1. **ルールは Rust の `crates/core` に集約する。** Tauri・時刻・ファイル・乱数の外部状態に依存させない。TypeScript 側でルールを再実装しない（接続可否も Rust に問い合わせる）。
2. **Tauri コマンドは薄く保つ。** 引数の変換と core の呼び出しだけにする。
3. **決定的に動かす。** 同じシード・同じ操作列なら必ず同じ結果になる。時間は固定刻みで進める。
4. **数値を直書きしない。** `data/*.json` から読む。
5. **物資を消さない、増やさない。** 仕入れで生まれ、出荷でだけ消える。撤去時も同様。
6. **製品コードで `unwrap()` / `expect()` / `any` を使わない。** テストと、起動時に埋め込みデータを読む箇所の `expect()` は例外とする。
7. **外部通信をしない。** CDN、解析、広告を入れない。Tauri の権限は必要最小限にする。

## TDD の進め方
1. `TASKS.md` から未完了の先頭のタスクを1つ選ぶ
2. 完了条件をテスト名の一覧にして示す
3. **Red**：テストを1つ書き、意図した理由で失敗することを確認する
4. **Green**：通すための最小の実装をする
5. **Refactor**：テストが通ったまま整理する
6. 3〜5 を繰り返し、最後に `npm run check` を通す
7. `TASKS.md` と、変更があれば仕様書を更新してからコミットする

不具合の修正も、再現テストから始める。テストを通すためにテストの期待値を緩めたり、`skip` にしたり、カバレッジの除外を増やしたりしない。

## コマンド
`package.json` に用意してある。よく使う3つは `make` でも実行できる。
```bash
npm run tauri dev      # アプリを起動
npm run test           # TypeScript のテスト
npm run test:rust      # Rust のテスト
npm run coverage       # 両方のカバレッジ（80% 未満で失敗）
npm run lint           # clippy / rustfmt / ESLint / Prettier / tsc
npm run format         # Prettier と rustfmt で整形
npm run check          # lint + coverage。完了前に必ず実行
npm run tauri build    # .app / .dmg を作成
npm run dist           # 配布用の .app / .dmg を作成し、検査する
make dev               # npm run tauri dev と同じ
make app               # 配布用の .app だけを作成し、検査する
make dmg               # npm run dist と同じ
```
プロトタイプは今すぐ使える。
```bash
cd prototype && npm test          # 仕様の参考テスト
cd prototype && npm run balance   # 難易度シミュレーション
```

## Git
- コミットは `種別: 日本語の説明`（例：`feat: ラインの撤去予約を追加`）。種別は feat / fix / test / refactor / docs / chore
- 1タスクにつき1ブランチを基本とする
- push、リリース、履歴の書き換えは、依頼があったときだけ行う

## 完了の定義
- [ ] タスクの完了条件をすべて満たす
- [ ] `npm run check` が成功する（カバレッジ 80% 以上を含む）
- [ ] 仕様・設計資料・`TASKS.md` が実装と一致している
- [ ] 確認できなかったこと（実機での操作感など）を日本語で報告した
