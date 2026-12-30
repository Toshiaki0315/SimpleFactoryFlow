# 設計

## 1. 全体像
```text
TypeScript（WebView）                     Rust
入力 → invoke(コマンド) ───────────────→ src-tauri（コマンド・ループ・保存）
描画 ← Channel（スナップショット） ←───────    ↓ 呼び出し
                                        crates/core（ルール。Tauri に依存しない）
```

- 状態の正は Rust にある。TypeScript は受け取ったスナップショットを描くだけ
- ルールを `crates/core` に分けることで、ウィンドウなしで高速にテストできる
- Web 版は、同じ `crates/core` を WebAssembly に変換し、ブラウザの中で動かす（8 を参照）。1〜7 は、断りのない限りアプリの説明

## 2. フォルダ構成（Phase 0 で作る形）
```text
SimpleFactoryFlow/
├── Cargo.toml              # workspace（crates/core, crates/play, crates/web, src-tauri）
├── rust-toolchain.toml     # Rust の版
├── package.json
├── index.html
├── src/                    # TypeScript
│   ├── main.ts             # 起動と組み立てだけ
│   ├── app.ts              # 表示と操作を Rust 側のゲームにつなぐ
│   ├── bridge/             # game（Rust 側を呼ぶ窓口）、host（つなぐ先の形）、tauri（アプリ）、web と open-web（Web 版）
│   ├── input/              # listen（ポインタ・キーの受け取り）、wiring（接続と撤去、タッチでの選択）、speed（再生速度）
│   ├── view/               # board（座標変換）、camera（盤面の拡大と移動）、playback（補間）、scene（描く内容）、draw（Canvas）、icons（物資と工程の絵）、path（形をたどる部品）、screen（描画の繰り返し）、effects（手応えの表示）、trucks（集荷のトラック）、hit（当たり判定）
│   ├── ui/                 # hud（上の帯）、difficulty（難易度の名前）、contents（各画面に出す内容）、panel（ダイアログ）、zoom（拡大縮小のボタン）、notice（お知らせ）、messages（エラーの文言）
│   └── generated/          # Rust から生成した型（手で編集しない）
├── tests/                  # TypeScript のテストで使う部品
├── crates/core/            # パッケージ名は factory-core（Rust 標準の core と区別する）
│   └── src/                # state, difficulty, node, item, line, removal, relief, dispatch, ending, challenge, calendar, step, spawn, upgrade, snapshot, records, config, rng
├── crates/play/            # アプリと Web 版で共通の部分（factory-play）。clock, play（進行）, ledger（記録の足し合わせと形）
├── crates/web/             # Web 版の窓口（factory-web）。WebAssembly に変換する
├── src-tauri/
│   ├── capabilities/
│   ├── tauri.conf.json
│   └── src/                # main, lib, commands, session, storage, lock
├── data/                   # balance.json, stages.json, stage-layouts.json と、難の hard-*.json（include_str! で埋め込む）
├── docs/
└── prototype/              # JavaScript 版の参考実装
```

## 3. crates/core
- 物資の通る工程の順番は `Difficulty::flow()` だけで決める。接続の可否、出現の抽選、画面に出す順番は、すべてこれに従う
- 設定は、難易度ごとに `GameConfig` を1つ持ち、`GameConfig::embedded(difficulty)` で読み込む。難は、`balance.json` に、違う項目だけを書いた `hard-balance.json` を重ねる。項目の中身は混ぜず、まるごと置き換える
- 工程ごとの重みと範囲（`spawnWeights`、`spawnAreas`）は、通る工程の分がちょうどそろっていなければ拒否する。ほかに、負の値、1 未満の強化の倍率、最初の間隔より長い下限、知らない項目、存在しないノード ID などは `ConfigError` で拒否する。扱うのはアプリに埋め込んだ設定だけなので、極端に大きい値までは調べない。初期ラインの工程順と残量は、ラインを引く規則（`connect`）で確かめる
- 主な入口：`Game::new(config, stage_id, seed)`、`step()`、`connect(from, to)`、`remove(line_id)`、`choose_upgrade(id)`、`start_challenge()`、`snapshot()`
- 接続の可否は `check_connection(from, to)` だけで判定し、`connect` と初期ラインも同じ判定を通す。撤去中の区間は必要な残量を 0 とし、`connect` で撤去を取り消す
- 過密を警告しているか（`warned`）と、出口のラインがないか（`stranded`）も Rust で判定し、スナップショットの `NodeView` に入れる。画面は、ゲージの値から判定し直さない
- ステージの個性（仕様 7）は、`stage-layouts.json` に、共通の値と違うところだけを書く。`GameConfig::with_layouts` が読んで `Stage::layout` に持たせ、`Game::new` が、そのゲームの数値と最初のノードに重ねる。重ねた結果も、共通の値と同じ条件で検証する。`stages.json` に入れないのは、プロトタイプと同じ値に保つため
- 次に出るノード（仕様 6.1）は、予告の時刻に `Game::next_spawn` へ決めておき、出るまで変えない。スナップショットでは、`nodes` に混ぜず `upcoming` で渡す。混ぜると、つなぐ相手や残量の目安に数えてしまうため
- 手応え（仕様 5.6）は、起きた回数を Rust で数える（`NodeView` の `shipped` と `relieved`）。画面は、前に描いた状態から増えた分だけを短く見せる。回数は減らないため、途中の状態が届かなくても見落とさない。返る残量は、消える前のラインの `refund` で分かる
- 納品と集荷のトラック（仕様 5.5）は、いつ来て何個移すかを Rust で決め、加工と同じ時計で数える。加工と違い、満杯でも、箱がなくても、時計を止めない。納品は、ノードの `interval` を1個あたりの間隔とし、`supplyTruckLoad` 個分ごとに来る。集荷は、`interval` が1台の来る間隔で、台数は `work_speed.shipping` に持つ
- どちらも `NodeView` の `truck` で、次に来るまでの時間（`wait`）、来た回数（`visits`）、積んで来る数（`brought`）、最後に移した数（`moved`）を渡す。画面は、`wait` に合わせて近づけ、`visits` が増えたら、荷を移して去るところを見せる。納品では、保管数はすぐに増えるので、荷台から移っている途中の分だけ、保管の列に描かない（`NodeShape` の `landed`）
- 操作の失敗は `Result<_, GameError>`。画面の日本語文言は TypeScript 側でエラー種別から決める
- 乱数はシード付きの自前（`rng.rs` の SplitMix64）。プロトタイプと同じ乱数列にする必要はない
- ID は型で区別する（`NodeId`、`LineId`）

### 1刻みの処理順
1. 日付を進める。週末に達したら `UPGRADE` にして終了
2. ノードの予告と出現
3. 搬送中の物資を進め、到着させる
4. 流れ切った撤去中ラインを取り除き、残量を返す
5. 各ノードの生成・加工・出荷。出荷で目標に達したら `CLEAR` にして終了。限界に挑戦の間は、目標を見ない
6. 各ノードの送り出し
7. 過密ゲージを更新し、満了なら `GAMEOVER`。同時に満了したら、先に置いたノードを原因とする

経過時間は 1/30 秒を足し合わせるため、小数の誤差がたまる。日付、過密、作業、送り出し、出現の時刻は `has_passed` で判定し、わずかな誤差を許して、1刻み遅れないようにする。

プロトタイプでは 5 と 6 をノードごとに続けて行い、カイゼンの倍率と仕入れの間隔を小数2〜3桁に、出現の位置を整数に丸める（製品版は丸めない）。結果の細部は一致しなくてよいが、仕様書の規則と難易度の傾向は一致させる。ノードを出すときに、ほかのノードの見た目やラインとの重なりを避ける規則と、出る前の予告（仕様 6.1）、ステージの個性（仕様 7）、限界に挑戦（仕様 3）、難易度の「難」、合流の交互（`branching.md`）、納品と集荷のトラック（仕様 5.5）は、製品版だけにある。

## 4. ゲームループ
- 固定刻み 1/30 秒。速く進めるときは、1回あたりの刻みを増やす（刻み幅は変えない）
- 実時間を刻みの数に直す `Clock`、決めた分だけ `step()` を呼んで決着を記録の変更に直す `Play` は、`crates/play` に置き、アプリと Web 版で同じものを使う
- 1倍速の速さは `balance.json` の `normalSpeed` で決め、`Clock` が実時間に掛ける。`crates/core` の規則は、実時間を知らない。画面の `Playback` も同じ倍率で進むように、スナップショットで渡す
- Rust のループが実時間をためて必要回数だけ `step()` を呼ぶ。遅れが 0.25 秒を超えた分は捨てる
- 各回の終わりに、前回から変化があればスナップショットを Tauri v2 の `Channel` で送る。停止中も、配線を変えれば届く
- スナップショットが届く間隔は一定ではない（実測で毎秒25回ほど）。補間は届いた回数ではなく `elapsedSeconds` を基準にする
- TypeScript は `requestAnimationFrame` で、表示用の時計（`Playback`）を実時間、`normalSpeed`、再生速度に合わせて進め、その時刻の前後のスナップショットの間を補間して描く
  - 補間するのは搬送中の物資の位置だけ。ラインやノードはいつも最新の状態で描き、操作をすぐ反映する
  - 上の帯の時計は、補間しない。スナップショットの `dayProgress` をそのまま針の角度にする。1日の長さを、画面は知らない
  - ベルトの桟は、`Playback` が進めた時間に搬送の速さ（`beltSpeed`）を掛けた距離だけ動かす。物資と同じ時計を使うため、ずれない
  - 物資の表示は最新より最大 0.15 秒（実時間）遅らせる。それより遅れたら、少し速く進めて取り戻す
- 盤面のどこをどの大きさで写すかは、`Camera` だけが持つ。描画と、ポインタの位置を盤面の座標に直す計算の両方で使うため、拡大しても操作の位置がずれない。拡大は見え方だけの話なので、Rust には伝えない
- ピンチは、WebKit では `gesturechange`、ほかのブラウザでは Control 付きの `wheel` として届く。両方を受け取る
- Canvas の画素数は「表示の大きさ × 画素の密度」にし、描画のたびに確かめる。密度の違う画面へ移してもにじまない
- やり直すときは、前のループが終わるのを待ってから次を始める。始めた直後は1倍速にする
- 前のゲームの送信済みの分があとから届くことがあるため、`src/bridge` で捨てる
- 新しいゲームを始められなければ、Rust 側では前のゲームが続いている。`src/bridge` は受け口を、`App` は盤面と止めていた速度を、前のゲームに戻す。待つ間に前のゲームから届いた最後の状態は、戻したあとに `catchUp` で受け取る。その間に終わっていれば、結果の画面が出る
- 速度は、答えを待たずに画面へ示す。断られたら、`SpeedControl` が最後に受け入れられた速度に戻す。続けて変えていれば、最後の答えだけで決める
- 状態は `Mutex` で守り、ロックしたまま送信やファイル操作をしない

### 画面の切り替え
- 週末カイゼン、クリア、ゲームオーバーの画面は、届いたスナップショットの `phase` が変わったときだけ開閉する。何を出すかは `contents.ts` が決め、`panel.ts` は `<dialog>` に組み立てるだけにする
- カイゼンの効果の数値と、工程スピードUPで速くなる工程は、`offers` に含めて Rust から渡す。画面には書かない
- 難易度は、ステージの一覧とスナップショットの `StageSummary`（`difficulty` と `flow`）で渡す。画面は、ステージの選択で難易度ごとに分けて並べる
- ステージの選択をプレイ中に開くと、速度を 0 にして止め、閉じるときに元の速度へ戻す。入れ違いで週末などに進んでいたら、その画面に替えて速度を戻す
- 初回の案内も、同じ方法で止めて開く。閉じたときに `mark_tutorial_seen` を呼ぶ。保存できなくても、起動している間は出し直さない
- 画面が見えなくなったことは、`document` の `visibilitychange` で知る。プレイ中で、何も開いていなければ速度を 0 にする。見えない間に次の週が始まったときも止める
- ボタンを押したら答えを待たずに閉じ、続けて押せないようにする。断られたら理由を出して開き直す。ゲームを始められなかったときは、押す前と同じ内容で開く
- 開いた直後の焦点は見出しに置く。ボタンに置くと、押していた Space で選んでしまう

### 見やすさ
- 「視差効果を減らす」は `prefers-reduced-motion` で知る。遊んでいる間に変わることがあるため、描画のたびに見る
- お知らせ（`#notice`）は、空の間も `display: none` にしない。対象から外れていると、出たときに読み上げられない
- ダイアログを開いている間は、外側が暗くなり、読み上げの対象からも外れる。お知らせは `Panel` がダイアログの中に移し、閉じたら外に戻す。先に出したお知らせも伝わるように、`aria-describedby` でダイアログの説明にする
- 説明のあるボタンは、`aria-label` で名前と説明を区切る。印を消した一覧には `role="list"` を付ける（Safari が一覧として扱わないため）

## 5. コマンド
| コマンド | 引数 | 戻り値 |
|---|---|---|
| `start_game` | `stageId`, `seed?`, `onSnapshot`（Channel） | なし。既存のゲームとループは終了させる |
| `connect_nodes` | `fromId`, `toId` | ラインの ID |
| `connection_candidates` | `fromId` | 接続できる相手と必要な残量の一覧（ドラッグ中の表示用） |
| `list_stages` | なし | すべての難易度のステージの一覧（ID、名前、目標出荷数、難易度、通る工程）。難易度は ID で決まるため、`start_game` には渡さない |
| `remove_line` | `lineId` | 即完了か撤去中か |
| `choose_upgrade` | `upgradeId` | なし |
| `start_challenge` | なし | なし。クリアしたゲームを、限界に挑戦として続ける。クリアしていなければ `not_cleared` で断る |
| `set_speed` | `speed`（`0` / `1` / `2`） | なし |
| `load_records` | なし | 記録（ステージごとのクリア回数と最短時間、限界に挑戦の最多出荷数、初回案内を見たか） |
| `mark_tutorial_seen` | なし | なし |

- `connection_candidates` は、ドラッグの開始時と、ドラッグ中にノード数・残量・接続数の上限・ライン（増減と撤去の状態）が変わったときに呼ぶ。最終的な可否は `connect_nodes` が決める。答えが前後して届いたら、最後の問い合わせの答えだけを使う。失敗も、続いているドラッグの最後の問い合わせの分だけ知らせる
- 操作を断ったときは、`{ "kind": "wrong_order" }` の形のエラー（`GameError`）で失敗する。残量不足だけは必要な量 `required` も付く
- 型は `ts-rs` で Rust から生成し、手書きの重複を避ける。`ts-rs` はテストのときだけ使い、アプリには含めない
- 生成した型は `cargo test` のたびに `src/generated/` へ書き出す（置き場所は `.cargo/config.toml`）。Rust の型を変えたら一緒にコミットする。忘れると CI が失敗する
- クリアしたときと、限界に挑戦してパンクしたときの記録保存は Rust 側で行い、画面からは任意の記録を書き込めない
- `load_records` と `mark_tutorial_seen` は、保存できていなければ `{ "kind": "save_failed" }`（`StorageError`）で失敗する。記録のファイルを開けなければ、`load_records` が `{ "kind": "read_failed" }` で失敗する

## 6. 保存
- 場所：Tauri の `app_data_dir()` の `records.json`
- 記録の更新（回数、最短時間、最多出荷数）は `crates/core` の `records`、書けなかった変更を覚えて足すことと JSON の形は `crates/play` の `ledger`、ファイルの読み書きは `src-tauri` の `storage` が受け持つ
- ゲームのループは、クリアや、限界に挑戦のパンクを画面に送る前に記録を残す。画面は、それが届いてから記録を読めば、今回の分も入っている。自己ベストを更新したかは、起動時や前のクリアで読んだ記録と比べて決める。最短が今回のタイムでなければ、同時に動く別のアプリが縮めたものなので、更新とは示さない。最多出荷数も同じように決める。タイムは、読み直しても末尾の桁まで変わらないようにする（`serde_json` の `float_roundtrip`）
- 一時ファイル（`records.json.tmp`）に書いてから置き換える。途中で終了しても、前の記録が残る。一時ファイルは毎回新しく作る。同じ名前のファイルやリンクが先にあれば、開かずに取り除くため、リンク先のファイルを書き換えない
- 記録は、使うたびにファイルを読み直す。書くときは、保存先のフォルダをロックして（`flock`）、読み直した内容に自分の変更だけを足す。同時に動くアプリが、互いの記録を消さない。1秒待ってもロックを取れなければ、保存できなかったものとして扱う
- ファイルがあるのに開けないときは、中身が無事かもしれないため、移さず、保存もしない。開けるようになれば、前の記録に、書けなかった分を足して残す
- 壊れている、版が違う、ありえない値があるときは `records.json.bak` に移して初期値で始める。ファイルは案内を閉じたときに初めてできるため、案内は見たものとして書き直す。前の控えがあれば置き換える。控えに移せなければ、元のファイルを守るため、そのときは保存しない
- 書けなかった記録は覚えておき、次に読むときと次に書くときに、もう一度書く
- 開発版（`npm run tauri dev`）と配布版は、同じ保存先を使う。同時に動かしてもよい

```json
{
  "version": 1,
  "tutorialSeen": true,
  "stages": { "stage-1": { "clearCount": 2, "bestTimeSeconds": 176.4 } },
  "challenges": { "stage-1": 312 }
}
```
- 難のステージは、`stage-1-hard` のように別の ID を持つ
- `challenges` は、限界に挑戦の最多出荷数。前の形のファイルにはなく、そのときは空として読む
- `version` は 1 のまま。増やすと、前の版のアプリが壊れたファイルとみなして控えに移し、クリアの記録まで見えなくなるため。前の版で書き直したときに消えるのは、`challenges` だけにする

## 7. アプリ設定
- 表示名 `Simple Factory Flow`、識別子 `com.toshiaki0315.simplefactoryflow`
- 識別子は保存場所に使われるため、配布後は変えない
- 最低 macOS 13、Apple シリコン専用。Intel Mac では動かない
- CSP を設定する。capabilities は空にする。自作のコマンドと `Channel` は、許可しなくても使える。Tauri のほかの機能を使うときは、必要な権限だけを足す
- 証明書を使わない簡易署名（アドホック署名）を付ける。付けないと、中身が署名と一致せず、壊れたアプリとして扱われるおそれがある。公証は受けないため、他の Mac では初回に Gatekeeper の警告が出る（開き方は README）
- 配布物は `npm run dist` で作る。実行ファイルにビルドした人のパスを残さず、できたものを `scripts/verify-bundle.sh` で検査する。CI でも同じことをし、続けて `scripts/verify-launch.sh` で起動する
- 部品のライセンス表示は、ビルドのたびに `scripts/licenses.mjs` が依存の一覧から作り、アプリの中に入れる。npm の部品は、部品が使う部品と、できた JavaScript に自分のプログラムを足すビルドの道具（Vite と Rolldown）も含める。MIT で本文を同梱していない部品は、その旨と標準の文面を示し、著作権表示は作らない。ほかのライセンスで本文が見つからなければ、ビルドを失敗させる

## 8. Web 版
```text
ブラウザの中
src/bridge/web.ts（タイマー・localStorage）─→ crates/web（JSON の窓口）─→ crates/play ─→ crates/core
```
- 画面（`src/`）はアプリと同じものを使う。違うのは `src/bridge` のつなぐ先（`#host`）だけで、アプリは `tauri.ts`、Web 版（`vite --mode web`）は `open-web.ts` を選ぶ。どちらのビルドにも、もう一方の分は入らない
- `crates/web` の `Host` は、コマンドの名前と引数をアプリと同じ形の JSON で受け、戻り値と断った理由も JSON で返す。ルールも、記録を直接書く口も持たない
- 時刻、乱数、保存先は `crates/web` に持ち込まず、`web.ts` から渡す。シードは、始めるたびに `web.ts` が決める
- 進行は、約 1/30 秒ごとのタイマーで、過ぎた実時間を `advance` に渡す。何刻み進めるかと、0.25 秒を超えた遅れを捨てることは、アプリと同じ `Clock` が決める
- 記録は、localStorage の `simple-factory-flow.records` に、アプリと同じ形の JSON で残す。GitHub Pages では、同じ人のほかのページと保存先を共有するため、キーに名前を付ける。壊れていれば `simple-factory-flow.records.bak` に移す。移せなければ、元の中身を上書きしない
- 読んで、足して、書く間は、ブラウザの排他の仕組み（Web Locks）で、同じブラウザの別のタブに書かせない。localStorage だけでは、2つのタブが同時に書くと、片方の記録が消える（試すと、2つのタブで3000回ずつ書いて、半分が消えた）
- 決着の記録は、書き終えてから画面に伝える。順番を待つ間は、ゲームを進めない。待つ間に次のゲームを始めても、前の結果は前の受け口にだけ伝える
- WebAssembly は最初に使うときに読み込む。失敗したら、画面の「もう一度」で読み直す
- 変換は `scripts/wasm.sh` が行い、`target/web/` に置く。中のファイルどうしは相対の場所で読むので、サイトの途中の場所に置いても動く
- CSP は、`vite.config.ts` がビルドのときに `<meta>` で付ける。GitHub Pages では、応答のヘッダーを決められないため。許すのは同じ場所との通信だけで、WebAssembly を動かすために `'wasm-unsafe-eval'` を足す。開発中は、Vite が自分のスタイルと通信を足すので付けない
- ライセンス表示は、アプリと同じ `scripts/licenses.mjs` が、Web 版に入る部品だけで作る。`target/web-public/` に置いたものを、Vite がそのまま `dist-web/` に写す
- 公開は、CI の `publish` のジョブが行う。GitHub Pages に書く権限は、このジョブだけに渡す
