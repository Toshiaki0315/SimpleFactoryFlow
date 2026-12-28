import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";

/** Web 版のページだけに付けるもの。アプリの分は `src-tauri/tauri.conf.json` にある。 */
const webPage: Plugin = {
  name: "web-page",
  transformIndexHtml: {
    // 先に付けて、アイコンの場所をビルドのときに直させる
    order: "pre",
    handler: (_html, { server }) => [
      // 開発中は、Vite が自分のスタイルと通信を足すので付けない
      ...(server ? [] : [{ tag: "meta", attrs: CONTENT_SECURITY_POLICY }]),
      {
        tag: "link",
        attrs: { rel: "icon", type: "image/png", href: "/src-tauri/icons/128x128.png" },
        injectTo: "head",
      },
      {
        tag: "a",
        attrs: { id: "licenses", href: "./licenses/index.html", target: "_blank" },
        children: "ライセンス",
        injectTo: "body",
      },
    ],
  },
};

/** ほかの場所と通信させない。WebAssembly は動かすが、文字列を JavaScript として動かすことは許さない。 */
const CONTENT_SECURITY_POLICY = {
  "http-equiv": "Content-Security-Policy",
  content: [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; "),
};

// Web 版（--mode web）は、Tauri の代わりに、WebAssembly にした Rust 側につなぐ
export default defineConfig(({ mode }) => ({
  plugins: mode === "web" ? [webPage] : [],
  // Web 版では、ライセンス表示をそのまま置く（scripts/licenses.mjs）
  publicDir: mode === "web" ? "target/web-public" : false,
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
