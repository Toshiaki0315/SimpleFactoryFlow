import { defineConfig } from "vite";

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
});
