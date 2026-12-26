import { defineConfig } from "vitest/config";

export default defineConfig({
  // Rust 側のエラー表示を消さない
  clearScreen: false,
  server: {
    // tauri.conf.json の devUrl と合わせる
    port: 1420,
    strictPort: true,
    watch: {
      ignored: ["**/src-tauri/**", "**/crates/**", "**/target/**", "**/prototype/**"],
    },
  },
  build: {
    // 対応する最も古い macOS 13 の WebView に合わせる
    target: "safari16",
  },
  test: {
    include: ["src/**/*.test.ts"],
    // 指定しないと、テストから読んだ CSS が空になる
    css: { include: /style\.css\?raw$/ },
    coverage: {
      provider: "v8",
      // テストのないファイルも集計に含める
      include: ["src/**/*.ts"],
      // 除外を増やすときは docs/testing.md の手順に従う
      exclude: ["src/main.ts", "src/generated/**", "src/**/*.test.ts"],
      thresholds: { lines: 80, functions: 80, statements: 80, branches: 80 },
    },
  },
});
