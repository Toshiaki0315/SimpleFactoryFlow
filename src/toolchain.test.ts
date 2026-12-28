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
    "wasm-bindgen",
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
  expect(/^ +tool: wasm-bindgen@(.+)$/m.exec(ci)?.[1]).toBe(version);
});

test("Web 版は、main への push で、ほかのジョブがすべて成功したときだけ公開する", () => {
  const jobs = ci
    .slice(ci.indexOf("\njobs:\n"))
    .split(/^ {2}(?=[a-z]+:$)/m)
    .slice(1);
  const names = jobs.map((job) => job.slice(0, job.indexOf(":")));
  const publish = jobs[names.indexOf("publish")] ?? "";
  const needs = /^ {4}needs: \[(.*)\]$/m.exec(publish)?.[1]?.split(", ") ?? [];
  expect(needs.sort()).toEqual(names.filter((name) => name !== "publish").sort());
  expect(publish).toMatch(
    /^ {4}if: github\.event_name == 'push' && github\.ref == 'refs\/heads\/main'$/m,
  );
  // 書き換える権限は、公開のジョブだけに渡す
  expect(publish.match(/: write$/gm)).toHaveLength(2);
  expect(ci.match(/: write$/gm)).toHaveLength(2);
});
