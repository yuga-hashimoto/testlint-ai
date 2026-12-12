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

export const RULES = {
  "empty-test": { severity: "error", description: "Test file defines test blocks with zero assertions" },
  "tautological-assertion": { severity: "error", description: "Assertion always passes regardless of implementation" },
  "swallowed-error": { severity: "error", description: "Empty catch/except block swallows failures inside test" },
  "focused-test": { severity: "error", description: "Focused test (.only/fit/fdescribe) skips the rest of the suite in CI" },
  "weak-existence-only": { severity: "warn", description: "All assertions only check existence/truthiness without verifying values" },
  "snapshot-only": { severity: "warn", description: "All assertions rely solely on snapshots without behavioral checks" },
  "over-mocking": { severity: "warn", description: "Excessive mocks/spies relative to actual assertions" },
  "hardcoded-sleep": { severity: "warn", description: "Hardcoded sleep/waitForTimeout introduces CI flakiness" },
  "skipped-test": { severity: "warn", description: "Skipped test left in suite" },
  "bare-pytest-raises": { severity: "warn", description: "pytest.raises(Exception/BaseException) is too broad without specific error or match" },
  "go-ignored-error": { severity: "warn", description: "Go test discards an error return with _ instead of asserting it" },
};

export function analyzeFile(filePath, content, options = {}) {
  const disabled = new Set(options.disabledRules || []);
  const issues = [];
  const lines = content.split(/\r?\n/);
  const isGo = /_test\.go$/i.test(filePath);
  const isPy = /\.py$/i.test(filePath);

  const add = (rule, severity, line, message) => {
    if (disabled.has(rule)) return;
    issues.push({ file: filePath, rule, severity, line, message });
  };

  let assertionCount = 0;
  let weakOnlyCount = 0;
  let snapshotOnlyCount = 0;
  let mockCount = 0;

  const assertRe = /\b(expect\s*\(|assert\b|t\.(Error|Errorf|Fatal|Fatalf|Fail|FailNow)|require\.|assert\.)/;
  const weakRe = /\.(toBeDefined|toBeTruthy|not\.toBeNull|not\.toBeUndefined)\(\)|assert\s+\w+\s+is\s+not\s+None/;
  const snapshotRe = /\.(toMatchSnapshot|toMatchInlineSnapshot)\s*\(/;
  const mockRe = /\b(jest\.mock|vi\.mock|jest\.spyOn|vi\.spyOn|sinon\.stub|unittest\.mock|MagicMock|@patch|monkeypatch\.setattr)\b/;
  const tautologyRe = /(expect\s*\(\s*(true|false|\d+|['"][^'"]*['"])\s*\)\s*\.\s*to(Be|Equal)\s*\(\s*\2\s*\)|^\s*assert\s+(True|1\s*==\s*1)\s*$)/;
  const focusedRe = /\b(it\.only|test\.only|describe\.only|fit|fdescribe)\s*\(/;
  const skipRe = /\b(it\.skip|test\.skip|describe\.skip|xit|xtest|@pytest\.mark\.skip|t\.Skip\()/;
  const sleepRe = /\b(waitForTimeout\s*\(|time\.sleep\s*\(|time\.Sleep\s*\(|new\s+Promise\s*\(\s*\w+\s*=>\s*setTimeout)/;
  const swallowedCatchRe = /catch\s*(\([^)]*\))?\s*\{\s*\}|except(\s+[\w.]+)?\s*:\s*pass\b/;
  const barePytestRaisesRe = /\bpytest\.raises\s*\(\s*(Exception|BaseException)\s*\)/;
  const goIgnoredErrRe = /(?:^|[;\s])(?:[A-Za-z0-9_]+\s*,\s*)?_\s*:?=\s*[\w.]+\s*\(/;

  lines.forEach((line, idx) => {
    const ln = idx + 1;
    if (assertRe.test(line)) assertionCount++;
    if (/testlint-ignore/.test(line)) return;
    if (weakRe.test(line)) weakOnlyCount++;
    if (snapshotRe.test(line)) snapshotOnlyCount++;
    if (mockRe.test(line)) mockCount++;

    if (tautologyRe.test(line)) {
      add("tautological-assertion", "error", ln, "Tautological assertion always passes regardless of implementation");
    }
    if (focusedRe.test(line)) {
      add("focused-test", "error", ln, "Focused test (.only/fit/fdescribe) skips other tests in CI");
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
    if (isPy && barePytestRaisesRe.test(line)) {
      add("bare-pytest-raises", "warn", ln, "Broad pytest.raises(Exception) without specific exception type or match=");
    }
    if (isGo && goIgnoredErrRe.test(line) && !/^\s*\/\//.test(line)) {
      add("go-ignored-error", "warn", ln, "Go test ignores return value/error with `_`; assert error explicitly");
    }
  });

  if (assertionCount === 0 && lines.some((l) => /\b(test|it|def test_|func Test)\b/.test(l))) {
    add("empty-test", "error", 1, "Test file defines tests but contains zero assertions");
  }
  if (assertionCount > 0 && weakOnlyCount === assertionCount) {
    add("weak-existence-only", "warn", 1, "All assertions only check existence/truthiness without verifying values");
  }
  if (assertionCount > 0 && snapshotOnlyCount === assertionCount) {
    add("snapshot-only", "warn", 1, "All assertions are snapshots without explicit behavioral assertions");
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

export function toSarif(issues, cwd = process.cwd()) {
  const rules = Object.entries(RULES).map(([id, meta]) => ({
    id,
    shortDescription: { text: meta.description },
    defaultConfiguration: { level: meta.severity === "error" ? "error" : "warning" },
  }));

  const results = issues.map((issue) => {
    const uri = path.isAbsolute(issue.file)
      ? path.relative(cwd, issue.file).split(path.sep).join("/")
      : issue.file.split(path.sep).join("/");
    return {
      ruleId: issue.rule,
      level: issue.severity === "error" ? "error" : "warning",
      message: { text: issue.message },
      locations: [
        {
          physicalLocation: {
            artifactLocation: { uri },
            region: { startLine: issue.line },
          },
        },
      ],
    };
  });

  return {
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    version: "2.1.0",
    runs: [
      {
        tool: {
          driver: {
            name: "testlint-ai",
            informationUri: "https://github.com/yuga-hashimoto/testlint-ai",
            rules,
          },
        },
        results,
      },
    ],
  };
}
