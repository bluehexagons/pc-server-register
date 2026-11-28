import assert from "node:assert/strict";
import test from "node:test";
import { extractRepositoryMap, groupSources, sourceMatches } from "../web/lib/repository-map.js";

test("README categories retain nested levels, document order and sibling boundaries", () => {
  const sources = extractRepositoryMap(`# Project
## Start here
- [Not in map](docs/other.md)
## Repository map
### Planning
#### Hardware
- [Compare](docs/compare.md)
#### Evidence
- [History](local/observations.csv)
### Maintenance
#### Schemas
##### Registers
- [Assets schema](templates/local/assets.csv)
- [Legacy dashboard path](local/assets.csv)
#### Site
- [Publish](web/README.md)
## Other section
- [Excluded](docs/excluded.md)
`);
  assert.deepEqual(
    sources.map((source) => [source.path, source.groups]),
    [
      ["docs/compare.md", ["Planning", "Hardware"]],
      ["local/observations.csv", ["Planning", "Evidence"]],
      ["local/assets.csv", ["Maintenance", "Schemas", "Registers"]],
      ["web/README.md", ["Maintenance", "Site"]],
    ],
  );
  const groups = groupSources(sources);
  assert.equal(groups[0]?.count, 2);
  assert.equal(groups[1]?.count, 2);
  assert.equal(groups[1]?.children[0]?.children[0]?.sources[0]?.label, "Assets schema");
  assert.equal(groups[1]?.children[1]?.label, "Site");
});

test("navigation ignores fenced examples, unsafe paths and duplicate links", () => {
  const sources = extractRepositoryMap(`~~~md
## Repository map
- [Example](docs/example.md)
~~~
## Repository map
### Guides
\`\`\`\`md
### Fake category
- [Fake](docs/fake.md)
\`\`\`
- [Still code](docs/code.md)
\`\`\`\`
- [Actual](docs/actual.md)
- [Duplicate](docs/actual.md)
- [Remote](https://example.test/guide.md)
- [Traversal](../outside.md)
- [Encoded traversal](docs/%2e%2e/outside.md)
- [Unsafe](javascript:alert)
`);
  assert.deepEqual(sources, [{ label: "Actual", path: "docs/actual.md", groups: ["Guides"] }]);
});

test("search matches category names and words in any order without changing records", () => {
  const source = {
    label: "Assets schema",
    path: "templates/local/assets.csv",
    groups: ["Project maintenance", "CSV schemas", "Register schemas"],
  };
  assert.equal(sourceMatches(source, "SCHEMAS assets"), true);
  assert.equal(sourceMatches(source, "maintenance csv"), true);
  assert.equal(sourceMatches(source, "local/assets"), true);
  assert.equal(sourceMatches(source, "schema laptops"), false);
  assert.equal(sourceMatches(source, "  "), true);
  assert.equal(source.label, "Assets schema");
});

test("groups accept repeated and prototype-like names without merging unrelated branches", () => {
  const groups = groupSources([
    { label: "A", path: "docs/a.md", groups: ["constructor", "Schemas"] },
    { label: "B", path: "docs/b.md", groups: ["Reference", "Schemas"] },
    { label: "C", path: "docs/c.md", groups: [] },
  ]);
  assert.equal(groups.length, 3);
  assert.notEqual(groups[0]?.children[0]?.key, groups[1]?.children[0]?.key);
  assert.equal(groups[2]?.label, "Other documents");
  assert.equal(groups[2]?.sources[0]?.path, "docs/c.md");
});
