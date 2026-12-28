import { vi } from "vitest";

/** 変換した WebAssembly（`target/web/`）の代わり。変換していなくても、テストを動かせるようにする。 */
const load = vi.fn(() => Promise.resolve());
export default load;

export class Host {
  call = () => '"記録"';
  mergeRecords = () => '{"backup":false,"write":"新しい記録"}';
  recordsWritten = vi.fn();
}
