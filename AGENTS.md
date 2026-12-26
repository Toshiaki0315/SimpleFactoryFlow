# AGENTS.md

AI コーディングエージェント向けの入口です。**ルールの本文は `CLAUDE.md` にあります。作業前に必ず読んでください。**

- やりとり、コミットメッセージ、コメント、資料は日本語で書く
- TDD で進め、Rust・TypeScript それぞれカバレッジ 80% 以上を保つ
- 仕様は `docs/specification.md`、数値は `data/*.json` を正とする
- Tauri は v2 を使う
- `docs/images/` と `prototype/` は、依頼なしに削除しない
