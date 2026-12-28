import { Channel, invoke } from "@tauri-apps/api/core";

import type { Host } from "./host";

/** アプリの Rust 側（`src-tauri`）につなぐ。 */
export const host: Host = {
  invoke,
  start: (args, onSnapshot) =>
    invoke("start_game", { ...args, onSnapshot: new Channel(onSnapshot) }),
};
