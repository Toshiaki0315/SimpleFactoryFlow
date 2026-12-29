# テスト方針

## 1. 基本
TDD（Red → Green → Refactor）で進める。カバレッジは **Rust・TypeScript それぞれ 80% 以上**を必須とし、自動で判定する。

| 対象 | 道具 | 判定 |
|---|---|---|
| Rust（workspace 全体） | `cargo-llvm-cov`（下のコマンド） | 行 80% |
| TypeScript | Vitest の `coverage.thresholds` | 行・関数・文・分岐 各 80% |

```bash
cargo llvm-cov --workspace --fail-under-lines 80 --ignore-filename-regex 'src-tauri/src/(main|lib)\.rs'
```

GitHub Actions（`.github/workflows/ci.yml`）が、`main` への push と PR の更新のたびに `npm run check`、起動の確認そのもののテスト（`npm run test:scripts`）、プロトタイプのテスト（易の数値が `data/balance.json`、`data/stages.json` と同じかを含む）、配布物の作成・検査（`npm run dist`）、できた `.app` の起動の確認（`scripts/verify-launch.sh`）を macOS で実行する。1つのジョブで順に行い、前の検査に失敗したら、配布物は作らない。

Web 版は、Linux の別のジョブで公開用のファイルを作り、`npm run test:web` で確かめる。`main` への push では、ほかのジョブもすべて成功したときだけ、そのファイルを GitHub Pages に公開する。PR では公開しない。

同じときに、Linux の別のジョブで、npm と Rust の依存関係に、公開されている脆弱性がないかを確かめる（`npm audit` と `cargo audit`）。開発用の道具と、macOS では使わない部品も対象にする。新しい脆弱性が公開されると、コードを変えていなくても失敗する。そのときは、直った版に上げる。まだなければ、影響を調べて `decisions.md` に書く。手元で確かめるときは `npm audit` を使う（`cargo audit` は、`cargo install cargo-audit` で入れておく）

80% は下限であり目標ではない。`crates/core` はルールの中心なので 90% 以上を目安にする。

## 2. カバレッジの除外
次だけを認める。増やすときは理由を `decisions.md` に書き、承認を得る。
- `src-tauri/src/main.rs`、`src-tauri/src/lib.rs`（起動と組み立てだけに保つ）
- `src/main.ts`（同上）
- `src/generated/`、設定ファイル、テストコード
- `prototype/`

`coverage.include` に `src/**/*.ts` を指定し、テストのないファイルも集計に含める。

Rust の単体テストは `node.rs` に対する `node/tests.rs` のように別ファイルに置く。同じファイルに書くと、必ず実行されるテストの行まで集計に入り、製品コードの率が高く見えるため。複数のテストで使う部品は `crates/core/src/tests.rs` に置く。

TypeScript のテストで使う部品（スナップショット、描画の命令を記録する Canvas、ポインタやキーの出来事、画面の部品の代わり）は、集計の対象になる `src/` の外の `tests/` に置く。

## 3. 層ごとの方針
| 層 | 主なテスト |
|---|---|
| `crates/core` | ルールの単体テスト、不変条件、長時間シミュレーション |
| `crates/play` | 時計、進行、記録の足し合わせを、時刻やファイルを使わずに検証 |
| `crates/web` | JSON の窓口を、変換する前の Rust のまま検証。変換したものは `npm run test:web` で動かす |
| `src-tauri` | `session`、`storage` を Tauri なしで検証。保存は一時フォルダを使う。`commands` は `tauri::test` の模擬の画面から呼ぶ |
| `src/view`、`src/input` | 座標変換、当たり判定、補間、操作の変換を純粋関数として検証 |
| 描画 | 描く内容を決める処理を分けて検証。Canvas は模擬の context で呼び出しを確認 |
| `src/ui`、`src/app.ts` | 画面に出す内容は純粋関数として検証。組み立てと画面の切り替えは、部品の代わりと模擬の invoke で確認 |
| `index.html`、`src/style.css` | 読み上げに必要な属性と指定が残っているかを、`src/page.test.ts` で文字として確認 |
| `src/bridge` | アプリの分は `@tauri-apps/api/mocks` で invoke を模擬。Web 版の分は、WebAssembly と保存先の代わりを使う |
| 配布物 | `scripts/verify-bundle.sh` で、`.app` と `.dmg` の署名、必要な macOS、使うライブラリ、ライセンス表示などを確認。起動は `scripts/verify-launch.sh`（7 を参照）。版と権限は `src/distribution.test.ts` |
| Web 版 | `npm run test:web` で、公開用のファイルを作り、読むものがそろっているか、CSP、ライセンス表示を確認。変換した WebAssembly は Node で動かし、開始、進行、配線、記録を確認。画面とブラウザごとの違いは手動で確認 |
| 実機 | 見た目、操作感、トラックパッド、VoiceOver での読み上げ、`.dmg` からのインストールと初回の警告は手動で確認 |

macOS の Tauri では公式の WebDriver による自動操作が使えない前提で、E2E は必須にしない。

## 4. 必ず守る不変条件
`proptest` で乱数の操作列を作り、`crates/core/src/tests/invariants.rs` で検証する。結果が毎回同じになるように、シードは固定する。広く探すときは環境変数で変える。
```bash
PROPTEST_RNG_SEED=2 PROPTEST_CASES=2000 cargo test -p factory-core 不変条件
```
1. 仕入れた数 = 出荷数 + 保管中 + 搬送中
2. 残量 + 敷設中（撤去中を含む）の消費量 = 初期値 + 週次の支給 + カイゼンの増分
3. 残量は負にならず、接続数は上限を超えない
4. 保管数は上限を超えない
5. その難易度で許可された工程順の接続しか存在しない
6. 同じシードと操作列なら同じ結果になる
7. `PLAYING` 以外では `step()` もライン操作も状態を変えない
8. ノードは、直前まで予告していた種類が、予告していた位置に出る
9. 限界に挑戦の間は、`CLEAR` にならない

## 5. プロトタイプから移すテスト
`prototype/tests/core.test.js` の19件のうち、次を除いて Rust へ移す。
- 交差の検出（MVP 対象外）
- `data/*.json` との一致（Rust は直接読むため不要。代わりに読み込みと値の検証を書く）

## 6. 難易度の回帰テスト
機械的なプレイヤーを `crates/core/src/tests/difficulty.rs` に置き、シード60個で傾向を確認する。数値を調整したら、次のコマンドで結果の表を見る。
```bash
cargo test -p factory-core 難易度 -- --nocapture
```
- 放置は、どの難易度でも、全ステージで必ずゲームオーバー
- ステージ1は、どの難易度でも、6秒に1手でクリア率 90% 以上
- クリア率は、どの難易度でも、ステージ1 > 2 > 3
- ステージ2と3のクリア率は、難のほうが低い。ただし 0% にはならない
- ステージ2では、どのカイゼンを選び続けても、コンベア増強だけを選ぶときの6割以上クリアできる
- クリアしたあとに限界に挑戦を続けると、必ずパンクで終わる（シード4個。ふだんの下限のままだと終わらないことがある、3秒に1手のプレイヤーで確かめる）

## 7. 配布物の起動の確認
`npm run dist` か `make app` のあとに実行する。ゲームのウィンドウが数秒だけ出る。
```bash
scripts/verify-launch.sh
```
- `.app` の実行ファイルを起動し、30秒以内にウィンドウが出て、その5秒後も動いていてウィンドウがあれば成功とする。待つ秒数は環境変数 `LAUNCH_TIMEOUT` で変えられる
- 一時的なホーム（`HOME` と `CFFIXED_USER_HOME`）で動かすため、遊んだ記録には触れない
- 終わらせるのは、自分が起動したプロセスだけ。開発版などが同時に動いていても止めない
- ウィンドウの中身、Finder から開いたときの動き、Gatekeeper の警告は調べない
- スクリプト自体は `npm run test:scripts` で確かめる。アプリの代わりのスクリプトを使うため、画面がなくても動く

## 8. 道具の版
手元と CI で結果が変わらないように、版を固定する。固定されているかは `src/toolchain.test.ts` で確かめる。

| 道具 | 版を書く場所 | 手元での扱い |
|---|---|---|
| Rust（clippy、rustfmt、llvm-tools を含む） | `rust-toolchain.toml` | rustup が、この版を選ぶ。なければダウンロードする（約122MB、展開後は約610MB） |
| `cargo-llvm-cov` | `.github/workflows/ci.yml` | 固定しない。結果が CI と違うときは、版をそろえて比べる |
| `cargo-audit` | `.github/workflows/ci.yml` | 固定しない |
| `wasm-bindgen`（Web 版への変換） | `Cargo.lock` と `.github/workflows/ci.yml` | 同じ版を入れる（README）。違えば変換が失敗する |
| Node.js | `.github/workflows/ci.yml`（使うジョブすべて） | 固定しない。24 を使う |

上げるときは、版だけを変えるブランチを作り、`npm run check` と `npm run dist` が通ることを確かめる。`cargo-llvm-cov` と `cargo-audit` は、同じファイルで使う `taiki-e/install-action` が新しい版を知らないことがあるので、一緒に上げる。
