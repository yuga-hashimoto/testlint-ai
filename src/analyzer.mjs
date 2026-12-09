import fs from "node:fs";
import path from "node:path";

const TEST_FILE_RE = /(\.(test|spec)\.(js|jsx|ts|tsx|mjs|cjs)|_test\.go|(^|\/)test_.*\.py|_test\.py)$/i;
const IGNORE_DIRS = new Set(["node_modules", ".git", "dist", "build", "coverage", ".venv", "venv", "vendor"]);

export function collectTestFiles(targetPath) {
  const results = [];
  const stat = fs.statSync(targetPath);
  if (stat.isFile()) {
    return [targetPath];
  }
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (IGNORE_DIRS.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (TEST_FILE_RE.test(full)) results.push(full);
    }
  }
  walk(targetPath);
  return results.sort();
}

export function analyzeFile(filePath, content) {
  const issues = [];
  const lines = content.split(/\r?\n/);

  const add = (rule, severity, line, message) => {
    issues.push({ file: filePath, rule, severity, line, message });
  };

  let assertionCount = 0;
  let weakOnlyCount = 0;
  let mockCount = 0;

  const assertRe = /\b(expect\s*\(|assert\b|t\.(Error|Fatal|Fail)|require\.|assert\.)/;
  const weakRe = /\.(toBeDefined|toBeTruthy|not\.toBeNull|not\.toBeUndefined)\(\)|assert\s+\w+\s+is\s+not\s+None/;
  const mockRe = /\b(jest\.mock|vi\.mock|jest\.spyOn|vi\.spyOn|sinon\.stub|unittest\.mock|MagicMock|@patch|monkeypatch\.setattr)\b/;
  const tautologyRe = /(expect\s*\(\s*(true|false|\d+|['"][^'"]*['"])\s*\)\s*\.\s*to(Be|Equal)\s*\(\s*\2\s*\)|^\s*assert\s+(True|1\s*==\s*1)\s*$)/;
  const skipRe = /\b(it\.skip|test\.skip|describe\.skip|xit|xtest|@pytest\.mark\.skip|t\.Skip\()/;
  const sleepRe = /\b(waitForTimeout\s*\(|time\.sleep\s*\(|new\s+Promise\s*\(\s*\w+\s*=>\s*setTimeout)/;
  const swallowedCatchRe = /catch\s*(\([^)]*\))?\s*\{\s*\}|except(\s+[\w.]+)?\s*:\s*pass\b/;

  lines.forEach((line, idx) => {
    const ln = idx + 1;
    if (assertRe.test(line)) assertionCount++;
    if (/testlint-ignore/.test(line)) return;
    if (weakRe.test(line)) weakOnlyCount++;
    if (mockRe.test(line)) mockCount++;

    if (tautologyRe.test(line)) {
      add("tautological-assertion", "error", ln, "Tautological assertion always passes regardless of implementation");
    }
    if (skipRe.test(line)) {
      add("skipped-test", "warn", ln, "Skipped test left in suite");
    }
    if (sleepRe.test(line)) {
      add("hardcoded-sleep", "warn", ln, "Hardcoded sleep/waitForTimeout introduces CI flakiness");
    }
    if (swallowedCatchRe.test(line)) {
      add("swallowed-error", "error", ln, "Empty catch/except block swallows failures inside test");
    }
  });

  if (assertionCount === 0 && lines.some((l) => /\b(test|it|def test_|func Test)\b/.test(l))) {
    add("empty-test", "error", 1, "Test file defines tests but contains zero assertions");
  }
  if (assertionCount > 0 && weakOnlyCount === assertionCount) {
    add("weak-existence-only", "warn", 1, "All assertions only check existence/truthiness without verifying values");
  }
  if (mockCount >= 4 && mockCount > assertionCount * 2) {
    add("over-mocking", "warn", 1, `High mock-to-assertion ratio (${mockCount} mocks vs ${assertionCount} assertions)`);
  }

  return {
    file: filePath,
    assertions: assertionCount,
    mocks: mockCount,
    issues,
  };
}
