import { expect, test } from "vitest";

import ci from "../.github/workflows/ci.yml?raw";
import cargoLock from "../Cargo.lock?raw";
import readme from "../README.md?raw";
import toolchain from "../rust-toolchain.toml?raw";

// 版を固定しないと、コードを変えていないのに CI が失敗することがある
const EXACT = String.raw`\d+\.\d+\.\d+`;

test("Rust の版を、修正版の番号まで固定する", () => {
  expect(toolchain).toMatch(new RegExp(`^channel = "${EXACT}"$`, "m"));
});

test("Rust の検査とカバレッジに使う部品を、版と一緒に入れる", () => {
  const components = /^components = \[(.*)\]$/m.exec(toolchain)?.[1] ?? "";
  expect(components.split(/,\s*/).sort()).toEqual(['"clippy"', '"llvm-tools"', '"rustfmt"']);
});

test("CI は、別の Rust を選ばず、固定した版を使う", () => {
  expect(ci).toMatch(/^ +(- )?run: rustup toolchain install$/m);
  expect(ci).not.toMatch(/rustup (default|override)|cargo \+|RUSTUP_TOOLCHAIN/);
});

test("CI のどのジョブでも、使う道具と Node の版を固定する", () => {
  const valuesOf = (key: string) =>
    [...ci.matchAll(new RegExp(`^ +${key}: (.+)$`, "gm"))].map((found) => found[1]);
  const tools = valuesOf("tool");
  expect(tools.map((tool) => tool?.split("@")[0]).sort()).toEqual([
    "cargo-audit",
    "cargo-llvm-cov",
  ]);
  for (const tool of tools) expect(tool).toMatch(new RegExp(`^[a-z-]+@${EXACT}$`));

  const nodes = valuesOf("node-version");
  expect(nodes[0]).toMatch(new RegExp(`^${EXACT}$`));
  expect(new Set(nodes).size).toBe(1);
});

test("Web 版への変換に使うものを、版をそろえて入れる", () => {
  expect(toolchain).toMatch(/^targets = \["wasm32-unknown-unknown"\]$/m);
  // 変換の道具は、使っている部品と同じ版でなければ動かない
  const version = /^name = "wasm-bindgen"\nversion = "(.+)"$/m.exec(cargoLock)?.[1];
  expect(version).toMatch(new RegExp(`^${EXACT}$`));
  const install = /cargo install wasm-bindgen-cli --version (\S+) --locked/.exec(readme);
  expect(install?.[1]).toBe(version);
});
