import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { analyzeFile } from "../src/analyzer.mjs";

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
