import assert from "node:assert/strict";
import test from "node:test";
import { matchesRecordKey, recordKeyFromFragment, recordRoute } from "../web/lib/record-links.js";

test("record links round-trip Unicode and special characters without changing the source path", () => {
  const key = { record_id: 'PC #1 / "café" & home' };
  const route = recordRoute("local/assets.csv", key);
  const [path, fragment] = route.slice(2).split("#");
  assert.equal(path, "local/assets.csv");
  assert.deepEqual(recordKeyFromFragment(decodeURIComponent(fragment ?? ""), ["record_id"]), key);
});

test("record selection requires the full stable key and matches exact values", () => {
  const headers = ["item_id", "use_case_id", "rank"];
  assert.deepEqual(recordKeyFromFragment('record={"item_id":"PC","use_case_id":"DEV"}', headers), {
    item_id: "PC",
    use_case_id: "DEV",
  });
  assert.equal(recordKeyFromFragment('record={"item_id":"PC"}', headers), null);
  assert.equal(
    matchesRecordKey({ record_id: "PC-10", notes: "PC-1" }, { record_id: "PC-1" }),
    false,
  );
  assert.equal(matchesRecordKey({ record_id: "PC-1" }, { record_id: "PC-1" }), true);
  assert.equal(matchesRecordKey({}, { toString: "anything" }), false);
});

test("malformed and non-key selections leave the register unselected", () => {
  for (const fragment of [
    "record={",
    "record=null",
    "record=[]",
    'record={"record_id":42}',
    'record={"record_id":""}',
    'record={"portfolio_id":"TEAM"}',
    'record={"record_id":"PC","status":"buy"}',
    "heading",
  ]) {
    assert.equal(
      recordKeyFromFragment(fragment, ["record_id", "portfolio_id", "status"]),
      null,
      fragment,
    );
  }
});
