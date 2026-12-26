import { expect, test } from "vitest";

import cargo from "../Cargo.toml?raw";
import { version } from "../package.json";
import capability from "../src-tauri/capabilities/default.json";

test("版は、package.json と Cargo.toml で同じにする", () => {
  expect(/^version = "([^"]+)"$/m.exec(cargo)?.[1]).toBe(version);
});

test("画面に、使っていない Tauri の権限を渡さない", () => {
  // 自作のコマンドと Channel は、権限を渡さなくても使える
  expect(capability.permissions).toEqual([]);
});
