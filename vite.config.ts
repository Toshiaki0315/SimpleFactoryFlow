import { defineConfig } from "vitest/config";

// Web 版（--mode web）は、Tauri の代わりに、WebAssembly にした Rust 側につなぐ
export default defineConfig(({ mode }) => ({
  // Rust 側のエラー表示を消さない
  clearScreen: false,
  server: {
    // アプリは tauri.conf.json の devUrl と合わせる。Web 版は、同時に動かせるように分ける
    port: mode === "web" ? 1421 : 1420,
    strictPort: true,
    watch: {
      ignored: ["**/src-tauri/**", "**/crates/**", "**/target/**", "**/prototype/**"],
    },
  },
  // GitHub Pages のように、サイトの途中の場所に置いても動くようにする
  base: mode === "web" ? "./" : "/",
  resolve: {
    alias: {
      // 変換していなくてもテストを動かせるように、テストでは代わりを使う
      "factory-web": mode === "test" ? "/tests/factory-web.ts" : "/target/web/factory_web.js",
      ...(mode === "web" && { "#host": "/src/bridge/open-web.ts" }),
    },
  },
  build: {
    outDir: mode === "web" ? "dist-web" : "dist",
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
}));
