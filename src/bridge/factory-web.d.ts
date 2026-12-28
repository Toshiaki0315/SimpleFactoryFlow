/** `scripts/wasm.sh` が作る `target/web/factory_web.js` のうち、使うところ。中身は `scripts/web.test.mjs` で確かめる。 */
declare module "factory-web" {
  /** WebAssembly を読み込む。 */
  export default function load(): Promise<unknown>;

  export class Host {
    call(request: string): string;
    advance(milliseconds: number): string;
    mergeRecords(stored?: string): string;
    recordsWritten(): void;
  }
}
