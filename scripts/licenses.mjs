/**
 * 配布するものに入る部品のライセンス表示を作る。アプリと Web 版のビルドのときに、自動で動く。
 *
 * node scripts/licenses.mjs         アプリの分を target/licenses/ に書き出す
 * node scripts/licenses.mjs --web   Web 版の分を target/web-public/licenses/ に書き出す
 * node scripts/licenses.mjs --list  部品の一覧だけを出す（--web と一緒に使える）
 */
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import process from "node:process";

const ROOT = join(import.meta.dirname, "..");
const WEB = process.argv.includes("--web");
const OUTPUT = join(ROOT, WEB ? "target/web-public/licenses" : "target/licenses");
/** 配布する Rust のパッケージと、その動く環境。 */
const APP = WEB ? "factory-web" : "simple-factory-flow";
const TARGET = WEB ? "wasm32-unknown-unknown" : "aarch64-apple-darwin";
/** Web 版の画面から外れる npm の部品。Rust 側とのつなぎ方が違うため（src/bridge）。 */
const APP_ONLY = ["@tauri-apps/api"];
/** 開発用の道具のうち、できた JavaScript に自分のプログラムを足すもの。ファイルを読み込む部分などに入る。 */
const BUILD_TOOLS = ["vite", "rolldown"];
const LICENSE_FILE = /^(licen[cs]e|copying|notice|unlicense)/i;

/** Web 版で、ライセンスの一覧にするページ。 */
const INDEX = `<!doctype html>
<html lang="ja">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>ライセンス — Simple Factory Flow</title>
  </head>
  <body>
    <h1>ライセンス</h1>
    <ul>
      <li><a href="LICENSE.txt">Simple Factory Flow</a></li>
      <li><a href="THIRD_PARTY_LICENSES.txt">使っている部品</a></li>
      <li><a href="RUST_LIBRARY_LICENSES.html">Rust の標準ライブラリ（英語）</a></li>
    </ul>
  </body>
</html>
`;

const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const run = (command, ...args) =>
  execFileSync(command, args, { cwd: ROOT, encoding: "utf8", maxBuffer: 2 ** 28 });

/** フォルダの直下にある、ライセンスの本文。 */
function textsIn(folder) {
  return readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isFile() && LICENSE_FILE.test(entry.name))
    .map((entry) => readFileSync(join(folder, entry.name), "utf8").replaceAll("\r\n", "\n").trim())
    .filter((text) => text !== "");
}

/** 実行ファイルに入る Rust の部品。テストやビルドだけで使うものは除く。 */
function rustPackages() {
  const options = ["--locked", "--format-version", "1", "--filter-platform", TARGET];
  const { packages, resolve } = JSON.parse(run("cargo", "metadata", ...options));
  const nodes = new Map(resolve.nodes.map((node) => [node.id, node]));
  const used = new Set();
  const visit = (id) => {
    if (used.has(id)) return;
    used.add(id);
    for (const { pkg, dep_kinds: kinds } of nodes.get(id).deps) {
      if (kinds.some(({ kind }) => kind === null)) visit(pkg);
    }
  };
  visit(packages.find(({ name }) => name === APP).id);
  return packages
    .filter(({ id, source }) => used.has(id) && source !== null)
    .map(({ name, version, license, repository, authors, manifest_path: manifest }) => ({
      name,
      version,
      license: license ?? "本文を参照",
      repository,
      authors,
      url: `https://crates.io/crates/${name}/${version}`,
      texts: textsIn(dirname(manifest)),
    }));
}

const isOneOf = (path, names) => names.some((name) => path === `node_modules/${name}`);

/** 画面に入る npm の部品。部品が使う部品と、ビルドの道具が足す分も含め、開発だけで使うものは除く。 */
function npmPackages() {
  const { packages: installed } = readJson(join(ROOT, "package-lock.json"));
  const used = Object.keys(installed).filter(
    (path) =>
      isOneOf(path, BUILD_TOOLS) ||
      (path !== "" && !installed[path].dev && !(WEB && isOneOf(path, APP_ONLY))),
  );
  return used.map((path) => {
    const folder = join(ROOT, path);
    const { name, version, license } = readJson(join(folder, "package.json"));
    const url = `https://www.npmjs.com/package/${name}/v/${version}`;
    // Vite の本文には、Vite が中に持つ部品の分も続く。配るものには入らないので除く
    const texts = textsIn(folder).map((text) =>
      text.split(/^# Licenses of bundled dependencies$/m)[0].trim(),
    );
    return { name, version, license, url, texts };
  });
}

/** 本文を同梱していない部品の本文を、ほかの部品か標準の文面で補う。 */
function supplement(item, all) {
  const { name, version, license, repository, authors = [] } = item;
  const lenders = all.filter((other) => other.texts.length > 0 && other.license === license);
  const lender =
    lenders.find((other) => repository && other.repository === repository) ??
    // MPL の本文には著作権者の名前が入らず、どの部品でも同じになる
    (license === "MPL-2.0" ? lenders[0] : undefined);
  if (lender) return lender.texts;
  if (/\bMIT\b/.test(license)) {
    const [, ...body] = readFileSync(join(ROOT, "LICENSE"), "utf8")
      .trim()
      .split(/^Copyright.*$/m);
    // 著作権者は分からないので、作らずに、分かることだけを書く
    const note =
      "この部品には、ライセンスの本文と著作権表示が入っていません。MIT License の標準の文面を示します。\n" +
      `部品の情報にある作者: ${authors.length > 0 ? authors.join(", ") : "記載なし"}`;
    return [`${note}\n\nMIT License${body.join("")}`];
  }
  throw new Error(`${name} ${version}（${license}）のライセンスの本文が見つかりません`);
}

const lineOf = ({ name, version, license, url }) => `${name} ${version} (${license}) ${url}`;

const packages = [...rustPackages(), ...npmPackages()].sort((a, b) => (a.name < b.name ? -1 : 1));

if (process.argv.includes("--list")) {
  process.stdout.write(packages.map((item) => `${lineOf(item)}\n`).join(""));
} else {
  // 同じ本文は1つにまとめ、使っている部品を並べる
  const users = new Map();
  for (const item of packages) {
    const texts = item.texts.length > 0 ? item.texts : supplement(item, packages);
    for (const text of texts) users.set(text, [...(users.get(text) ?? []), lineOf(item)]);
  }
  const rule = "=".repeat(80);
  const sections = [...users].map(([text, lines]) =>
    [rule, ...lines, rule, "", text, ""].join("\n"),
  );
  const intro =
    "Simple Factory Flow が使っている部品と、そのライセンスです。\n" +
    "Rust の標準ライブラリの分は、RUST_LIBRARY_LICENSES.html にあります。\n" +
    "ソースコードは、部品ごとの URL から入手できます。\n";
  mkdirSync(OUTPUT, { recursive: true });
  writeFileSync(join(OUTPUT, "THIRD_PARTY_LICENSES.txt"), [intro, ...sections].join("\n"));
  copyFileSync(
    join(run("rustc", "--print", "sysroot").trim(), "share/doc/rust/COPYRIGHT-library.html"),
    join(OUTPUT, "RUST_LIBRARY_LICENSES.html"),
  );
  // アプリでは、LICENSE は tauri.conf.json の指定で入る
  if (WEB) {
    copyFileSync(join(ROOT, "LICENSE"), join(OUTPUT, "LICENSE.txt"));
    writeFileSync(join(OUTPUT, "index.html"), INDEX);
  }
  process.stdout.write(`${packages.length} 個の部品のライセンスを書き出しました\n`);
}
