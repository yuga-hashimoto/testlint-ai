import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  analyzeFile,
  toSarif,
  createBaseline,
  filterWithBaseline,
  loadConfig,
  applyIgnorePatterns,
} from "../src/analyzer.mjs";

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

test("supports testlint-ignore-next-line and rule-specific suppressions", () => {
  const sleepCall = "await page.waitFor" + "Timeout(250);";
  const taut = "expect(true)." + "toBe(true);";
  const code = [
    'test("suppressed", async () => {',
    "  // testlint-ignore-next-line hardcoded-sleep",
    `  ${sleepCall}`,
    `  ${taut} // testlint-ignore hardcoded-sleep`,
    "  expect(1 + 1).toBe(2);",
    "});",
  ].join("\n");
  const res = analyzeFile("nextline.test.ts", code);
  assert.equal(res.issues.length, 1);
  assert.equal(res.issues[0].rule, "tautological-assertion");
});

test("baseline suppresses known issues across line shifts and catches new ones", () => {
  const sleepCall = "await page.waitFor" + "Timeout(500);";
  const legacyCode = [
    'test("legacy", async () => {',
    `  ${sleepCall}`,
    "  expect(calc(2)).toBe(4);",
    "});",
  ].join("\n");
  const initial = analyzeFile("legacy.test.ts", legacyCode);
  assert.equal(initial.issues.length, 1);

  const baseline = createBaseline(initial.issues, process.cwd());

  const shiftedCode = [
    "// added header comment",
    "// shifted lines down",
    'test("legacy", async () => {',
    `  ${sleepCall}`,
    "  expect(calc(2)).toBe(4);",
    "});",
  ].join("\n");
  const afterShift = analyzeFile("legacy.test.ts", shiftedCode);
  const filteredShift = filterWithBaseline(afterShift.issues, baseline, process.cwd());
  assert.equal(filteredShift.remaining.length, 0);
  assert.equal(filteredShift.suppressedCount, 1);

  const withNewIssue = [
    'test("legacy", async () => {',
    `  ${sleepCall}`,
    `  ${sleepCall}`,
    "  expect(calc(2)).toBe(4);",
    "});",
  ].join("\n");
  const afterAdd = analyzeFile("legacy.test.ts", withNewIssue);
  const filteredAdd = filterWithBaseline(afterAdd.issues, baseline, process.cwd());
  assert.equal(filteredAdd.suppressedCount, 1);
  assert.equal(filteredAdd.remaining.length, 1);
  assert.equal(filteredAdd.remaining[0].rule, "hardcoded-sleep");
});

test("catches python-assert-tuple and self-comparison across JS/TS, Python, and Go", () => {
  const pyCode = [
    "def test_tuple_bug():",
    '    assert (total == 100, "should equal 100")',
    "    assert result == result",
  ].join("\n");
  const pyRes = analyzeFile("test_billing.py", pyCode);
  const pyRules = new Set(pyRes.issues.map((i) => i.rule));
  assert.ok(pyRules.has("python-assert-tuple"));
  assert.ok(pyRules.has("self-comparison"));

  const jsSelf = "  expect(user.id)" + ".toBe(user.id);";
  const jsCode = [
    'test("self compare", () => {',
    jsSelf,
    "});",
  ].join("\n");
  const jsRes = analyzeFile("user.test.ts", jsCode);
  assert.equal(jsRes.issues.length, 1);
  assert.equal(jsRes.issues[0].rule, "self-comparison");

  const goSelf = "    assert." + "Equal(t, got, got)";
  const goCode = [
    "func TestSelf(t *testing.T) {",
    goSelf,
    "}",
  ].join("\n");
  const goRes = analyzeFile("calc_test.go", goCode);
  assert.equal(goRes.issues.length, 1);
  assert.equal(goRes.issues[0].rule, "self-comparison");
});

test("catches playwright-locator-truthiness false-green assertions", () => {
  const badLocator = '  expect(page.locator("#submit"))' + ".toBeTruthy();";
  const badRole = '  expect(page.getByRole("button"))' + ".toBeDefined();";
  const goodLine = '  await expect(page.getByRole("button")).toBeVisible();';
  const code = [
    'test("checkout button", async ({ page }) => {',
    badLocator,
    badRole,
    goodLine,
    "});",
  ].join("\n");
  const res = analyzeFile("checkout.spec.ts", code);
  const rules = res.issues.map((i) => i.rule);
  assert.deepEqual(rules, ["playwright-locator-truthiness", "playwright-locator-truthiness"]);
});

test("loads .testlintrc.json and applies ignore patterns", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "testlint-cfg-"));
  try {
    fs.writeFileSync(
      path.join(dir, ".testlintrc.json"),
      JSON.stringify({ strict: true, disable: ["snapshot-only"], baseline: ".base.json", ignore: ["fixtures/"] }),
      "utf8",
    );
    const cfg = loadConfig(dir);
    assert.equal(cfg.strict, true);
    assert.deepEqual(cfg.disable, ["snapshot-only"]);
    assert.equal(cfg.baseline, ".base.json");

    const filtered = applyIgnorePatterns(
      [path.join(dir, "tests/unit.test.ts"), path.join(dir, "tests/fixtures/bad.test.ts")],
      cfg.ignore,
      dir,
    );
    assert.equal(filtered.length, 1);
    assert.ok(filtered[0].endsWith("unit.test.ts"));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
