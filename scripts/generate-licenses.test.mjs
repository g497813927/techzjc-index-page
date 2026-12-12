import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { markdownCodeBlock } from "../src/utils/markdownCodeBlock.ts";

const script = fileURLToPath(new URL("./generate-licenses.mjs", import.meta.url));

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "site-licenses-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const packages = {};
  function add(location, manifest, files = {}, flags = {}) {
    const dir = path.join(root, location);
    fs.mkdirSync(dir, { recursive: true });
    const pkg = { version: "1.0.0", ...manifest };
    packages[location] = { version: pkg.version, ...flags };
    fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify(pkg));
    for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), text);
  }
  add("", { name: "site", private: true }, { LICENSE: "Project license" }, { name: "site" });
  const run = () => {
    fs.writeFileSync(path.join(root, "package-lock.json"),
      JSON.stringify({ lockfileVersion: 3, packages }));
    return spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" });
  };
  const read = () => fs.readFileSync(path.join(root, "public/LICENSES.json"), "utf8");
  return { add, run, read, packages, root };
}

test("includes installed production packages exactly once per version in stable order", t => {
  const { add, run, read, packages, root } = fixture(t);
  const pkg = {
    name: "@example/core",
    license: "MIT OR Apache-2.0",
    repository: { url: "git+https://github.com/example/core.git" },
  };
  const files = { "README.md": "not the license", "LICENSE.md": "Full text\n" };
  add("node_modules/@example/core", pkg, files);
  add("node_modules/foo", { name: "foo", licenses: [{ type: "BSD-2-Clause" }] });
  add("node_modules/foo/node_modules/@example/core", pkg, files);
  add("node_modules/alias", { ...pkg, version: "2.0.0" }, files, { name: pkg.name, optional: true });
  add("node_modules/dev", { name: "dev" }, {}, { dev: true });
  packages["node_modules/uninstalled"] = { optional: true };
  packages["node_modules/absent-optional"] = { devOptional: true };

  const result = run();
  assert.equal(result.status, 0, result.stderr);
  const first = read();
  assert.equal(first.includes(root), false);
  const rows = JSON.parse(first);
  assert.deepEqual(rows.map(x => x.id), ["@example/core@1.0.0", "@example/core@2.0.0", "foo@1.0.0", "site@1.0.0"]);
  assert.deepEqual(rows[0], {
    id: "@example/core@1.0.0", name: "@example/core", version: "1.0.0",
    licenses: "MIT OR Apache-2.0", licenseFile: "node_modules/@example/core/LICENSE.md",
    repository: "https://github.com/example/core", licenseText: "Full text\n",
  });
  assert.equal(rows[2].licenses, "BSD-2-Clause");
  assert.equal(rows[2].licenseText, "");
  assert.equal(rows[3].licenses, "SEE LICENSE IN LICENSE");
  assert.equal(run().status, 0);
  assert.equal(read(), first);
});

test("retains notices without guessing a license from README text", t => {
  const { add, read, run } = fixture(t);
  add("node_modules/x", { name: "x", repository: "example/x" }, { "README.md": "Apache example" });
  add("node_modules/y", { name: "y" }, { COPYING: "Terms", "README.md": "Read me" });
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  const [, x, y] = JSON.parse(read());
  assert.equal(x.licenses, "NOASSERTION");
  assert.equal(x.licenseText, "Apache example");
  assert.equal(x.repository, "https://github.com/example/x");
  assert.equal(y.licenses, "SEE LICENSE IN COPYING");
  assert.equal(y.licenseText, "Terms");
});

test("keeps installed optional production dependencies also used by development", t => {
  const { add, read, run } = fixture(t);
  add("node_modules/shared", { name: "shared" }, {}, { devOptional: true });
  add("node_modules/dev-only", { name: "dev-only" }, {}, { dev: true, optional: true });
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(read()).map(row => row.name), ["shared", "site"]);
});

test("Markdown notices with code examples stay in one literal block", () => {
  assert.equal(markdownCodeBlock("yaml", "name: example"), "```yaml\nname: example\n```");
  const sample = "Usage\n````js\nconst message = 'example';\n````\nMore notes";
  assert.equal(markdownCodeBlock("text", sample), "`````text\n" + sample + "\n`````");
});

test("an incomplete or stale install cannot overwrite the last good inventory", t => {
  const { add, run, read, packages } = fixture(t);
  assert.equal(run().status, 0);
  const before = read();
  packages["node_modules/lib"] = { version: "2.0.0" };
  assert.notEqual(run().status, 0);
  add("node_modules/lib", { name: "lib" });
  packages["node_modules/lib"].version = "2.0.0";
  assert.notEqual(run().status, 0);
  assert.equal(read(), before);
});

test("only publishes regular notices and public HTTPS repository URLs", t => {
  const { add, read, run, root } = fixture(t);
  add("node_modules/lib", { name: "lib", repository: "git+https://user@example.org/lib.git" },
    { "README.md": "Fallback", "LICENSE.txt": "Terms" });
  fs.symlinkSync(path.join(root, "LICENSE"), path.join(root, "node_modules/lib/LICENSE"));
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  const [lib] = JSON.parse(read());
  assert.equal(lib.licenseText, "Terms");
  assert.equal(lib.repository, undefined);
});
