.DEFAULT_GOAL := help
# npm が部品を入れ終えたときに書くファイル
PACKAGES := node_modules/.package-lock.json
.PHONY: help dev web app dmg

help: ## コマンドの一覧を出す
	@awk -F ':.*## ' '/^[a-z]+:.*## / { printf "make %-5s %s\n", $$1, $$2 }' $(MAKEFILE_LIST)

dev: $(PACKAGES) ## 開発版を起動する（終わるときは Ctrl+C）
	npm run tauri dev

web: $(PACKAGES) ## Web 版をブラウザで開く（終わるときは Ctrl+C）
	npm run dev:web -- --open

app: $(PACKAGES) ## .app を作って検査する
	scripts/dist.sh app
	@echo "できました: target/release/bundle/macos/Simple Factory Flow.app"

dmg: $(PACKAGES) ## 配布用の .dmg を作って検査する（.app もできる）
	scripts/dist.sh
	@echo "できました: target/release/bundle/dmg/"

# 初めてのときと、使う部品の版が変わったときに、npm の部品を入れ直す
$(PACKAGES): package-lock.json
	npm ci
