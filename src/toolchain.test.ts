import { expect, test } from "vitest";

import ci from "../.github/workflows/ci.yml?raw";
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

test("CI で使う cargo-llvm-cov と Node の版を固定する", () => {
  expect(ci).toMatch(new RegExp(`^ +tool: cargo-llvm-cov@${EXACT}$`, "m"));
  expect(ci).toMatch(new RegExp(`^ +node-version: ${EXACT}$`, "m"));
});
