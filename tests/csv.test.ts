import assert from "node:assert/strict";
import test from "node:test";
import { parseCsv } from "../web/lib/csv.js";

test("CSV parser handles commas, embedded newlines, and escaped quotes", () => {
  const csv = parseCsv(
    'id,note,details\r\n1,"one, two","first line\nsecond line"\r\n2,"say ""hello""",done\r\n',
  );

  assert.deepEqual(csv.headers, ["id", "note", "details"]);
  assert.deepEqual(csv.records, [
    { id: "1", note: "one, two", details: "first line\nsecond line" },
    { id: "2", note: 'say "hello"', details: "done" },
  ]);
});

test("CSV parser skips blank records and preserves empty trailing cells", () => {
  const csv = parseCsv("id,name,notes\n1,Ada,\n\n2,Lin,\n");

  assert.deepEqual(csv.records, [
    { id: "1", name: "Ada", notes: "" },
    { id: "2", name: "Lin", notes: "" },
  ]);
});

test("CSV parser accepts UTF-8 byte order marks, including a quoted first header", () => {
  assert.deepEqual(parseCsv('\uFEFF"id",name\n1,Ada\n').headers, ["id", "name"]);
});

test("CSV parser handles blank records consistently with and without a final newline", () => {
  for (const ending of ['""', ",", ',""', '"",""']) {
    for (const newline of ["", "\n", "\r\n"]) {
      assert.deepEqual(parseCsv(`id,note\n1,ok\n${ending}${newline}`).records, [
        { id: "1", note: "ok" },
      ]);
    }
  }
  assert.deepEqual(parseCsv('id,note\n1,""').records, [{ id: "1", note: "" }]);
});

test("CSV parser rejects headers and row widths that would lose data", () => {
  assert.throws(() => parseCsv(""), /missing a header/);
  assert.throws(() => parseCsv("\n"), /empty column name/);
  assert.throws(() => parseCsv('""'), /empty column name/);
  assert.throws(() => parseCsv(",,\n1,2,3\n"), /empty column name/);
  assert.throws(() => parseCsv("id,id\n1,2\n"), /duplicate column names/);
  assert.throws(() => parseCsv("id,\n1,2\n"), /empty column name/);
  assert.throws(() => parseCsv("id,name\n1,Ada,extra\n"), /3 fields; expected 2/);
  assert.throws(() => parseCsv("id,name\n1\n"), /1 fields; expected 2/);
});

test("CSV parser rejects unclosed quotes and quotes embedded in unquoted fields", () => {
  assert.throws(() => parseCsv('id,note\n1,"unfinished'), /ends inside a quoted field/);
  assert.throws(() => parseCsv('id,note\n1,part"way'), /quote in unquoted field/);
  assert.throws(() => parseCsv('id,note\n1,"quoted"tail'), /after closing quote/);
});

test("typed CSV parsing rejects files missing required headers", () => {
  assert.throws(
    () =>
      parseCsv<Record<string, string> & { asset_id: string }>("name\nWorkstation\n", ["asset_id"]),
    /CSV is missing required headers: asset_id/,
  );
});
