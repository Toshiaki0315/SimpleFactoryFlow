import { RECORDS_KEY, WebHost } from "./web";

/** Web 版で、ブラウザの中の Rust 側につなぐ。WebAssembly は、最初に使うときに読み込む。 */
export const host = new WebHost(
  async () => {
    const { default: load, Host } = await import("factory-web");
    await load();
    return new Host();
  },
  () => localStorage,
  (work) => navigator.locks.request(RECORDS_KEY, work),
);
