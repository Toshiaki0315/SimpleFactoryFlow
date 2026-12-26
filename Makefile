.DEFAULT_GOAL := help
.PHONY: help dev app dmg

help: ## コマンドの一覧を出す
	@awk -F ':.*## ' '/^[a-z]+:.*## / { printf "make %-5s %s\n", $$1, $$2 }' $(MAKEFILE_LIST)

dev: node_modules ## 開発版を起動する（終わるときは Ctrl+C）
	npm run tauri dev

app: node_modules ## .app を作って検査する
	scripts/dist.sh app
	@echo "できました: target/release/bundle/macos/Simple Factory Flow.app"

dmg: node_modules ## 配布用の .dmg を作って検査する（.app もできる）
	scripts/dist.sh
	@echo "できました: target/release/bundle/dmg/"

# 初めてのときだけ、npm の部品を入れる
node_modules:
	npm ci
