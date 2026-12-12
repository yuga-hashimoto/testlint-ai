import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { analyzeFile, toSarif } from "../src/analyzer.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

test("detects AI test theater anti-patterns", () => {
  const badTest = fs.readFileSync(path.join(__dirname, "fixtures", "bad_sample.txt"), "utf8");
  const res = analyzeFile("payment.test.ts", badTest);
  const rules = new Set(res.issues.map((i) => i.rule));
  assert.ok(rules.has("tautological-assertion"));
  assert.ok(rules.has("hardcoded-sleep"));
  assert.ok(rules.has("swallowed-error"));
  assert.ok(rules.has("skipped-test"));
});

test("detects empty test file without assertions", () => {
  const res = analyzeFile("empty.test.js", `test("does something", () => { doWork(); });`);
  assert.equal(res.issues.length, 1);
  assert.equal(res.issues[0].rule, "empty-test");
});

test("respects inline testlint-ignore comments", () => {
  const suppressed = `test("ok", () => { expect(true).toBe(true); // testlint-ignore\n });`;
  const res = analyzeFile("suppressed.test.js", suppressed);
  assert.equal(res.issues.length, 0);
});

test("passes clean behavioral tests with zero issues", () => {
  const goodTest = `
test("calculates JPY tax rounding down", () => {
  assert.equal(calcTax(1005), 100);
  assert.equal(calcTax(0), 0);
});
`;
  const res = analyzeFile("tax.test.mjs", goodTest);
  assert.equal(res.issues.length, 0);
});

test("detects focused-test and snapshot-only in JS/TS", () => {
  const code = [
    "it." + 'only("renders widget", () => {',
    "  expect(render()).toMatchSnapshot();",
    "});",
  ].join("\n");
  const res = analyzeFile("widget.test.tsx", code);
  const rules = new Set(res.issues.map((i) => i.rule));
  assert.ok(rules.has("focused-test"));
  assert.ok(rules.has("snapshot-only"));
});

test("detects bare-pytest-raises in Python tests", () => {
  const py = `
def test_bad_raises():
    with pytest.raises(Exception):
        risky()
    assert result == 1
`;
  const res = analyzeFile("test_api.py", py);
  const rules = new Set(res.issues.map((i) => i.rule));
  assert.ok(rules.has("bare-pytest-raises"));
});

test("detects go-ignored-error and time.Sleep in Go tests", () => {
  const goCode = [
    "func TestOrder(t *testing.T) {",
    "    res, _ := createOrder()",
    "    time." + "Sleep(100 * time.Millisecond)",
    "    if res == nil {",
    '        t.Fatal("nil")',
    "    }",
    "}",
  ].join("\n");
  const res = analyzeFile("order_test.go", goCode);
  const rules = new Set(res.issues.map((i) => i.rule));
  assert.ok(rules.has("go-ignored-error"));
  assert.ok(rules.has("hardcoded-sleep"));
});

test("supports disabledRules and SARIF 2.1.0 output", () => {
  const code = `test("x", () => { expect(1).toMatchSnapshot(); });`;
  const suppressed = analyzeFile("snap.test.js", code, { disabledRules: ["snapshot-only"] });
  assert.equal(suppressed.issues.length, 0);

  const res = analyzeFile("snap.test.js", code);
  const sarif = toSarif(res.issues, process.cwd());
  assert.equal(sarif.version, "2.1.0");
  assert.equal(sarif.runs[0].tool.driver.name, "testlint-ai");
  assert.equal(sarif.runs[0].results.length, 1);
  assert.equal(sarif.runs[0].results[0].ruleId, "snapshot-only");
});
