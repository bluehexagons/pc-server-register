import assert from "node:assert/strict";
import test from "node:test";
import { httpUrl, sourcePath, sourceRoute } from "../web/lib/links.js";

test("external source links accept only valid HTTP(S) URLs", () => {
  assert.equal(
    httpUrl("https://example.test/source?a=1&b=2"),
    "https://example.test/source?a=1&b=2",
  );
  for (const value of [
    "javascript:alert(1)",
    "data:text/html,test",
    "file:///tmp/test",
    "//example.test",
    "https://",
    "https://exam\nple.test",
  ]) {
    assert.equal(httpUrl(value), null, value);
  }
});

test("repository routes reject traversal, URL schemes, and malformed encoding", () => {
  assert.equal(sourcePath("./docs/nested/my%20guide.md"), "docs/nested/my guide.md");
  for (const value of [
    "../README.md",
    "docs/../README.md",
    "/README.md",
    "//other.test/data.csv",
    "https://other.test/data.csv",
    "javascript:README.md",
    "docs/%2e%2e/README.md",
    "docs/%252e%252e/README.md",
    "docs%2f..%2fREADME.md",
    "docs/test.md?query=1",
    "docs/test.md#heading",
    "docs/test%ZZ.md",
    "docs/test.txt",
    "docs\\test.md",
  ]) {
    assert.equal(sourcePath(value), null, value);
  }
});

test("repository routes round-trip Unicode, spaces, and heading fragments", () => {
  const path = "docs/nested/café guide.md";
  const route = sourceRoute(path, "price & fit");
  assert.equal(route, "#/docs/nested/caf%C3%A9%20guide.md#price%20%26%20fit");
  assert.equal(sourcePath(route.slice(2).split("#")[0] ?? ""), path);
});
