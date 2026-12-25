import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const TEST_FILE_RE = /(\.(test|spec)\.(js|jsx|ts|tsx|mjs|cjs)|_test\.go|(^|\/)test_.*\.py|_test\.py)$/i;
const IGNORE_DIRS = new Set(["node_modules", ".git", "dist", "build", "coverage", ".venv", "venv", "vendor"]);

export function isTestFile(filePath) {
  return TEST_FILE_RE.test(filePath.split(path.sep).join("/"));
}

export function collectDiffTestFiles(baseRef, cwd = process.cwd(), { staged = false } = {}) {
  const gitArgs = staged
    ? ["diff", "--cached", "--name-only", "--diff-filter=ACMR"]
    : ["diff", "--name-only", "--diff-filter=ACMR", baseRef];
  const out = execFileSync("git", gitArgs, { cwd, encoding: "utf8" });
  return out
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((rel) => rel && isTestFile(rel))
    .map((rel) => path.resolve(cwd, rel))
    .filter((full) => fs.existsSync(full))
    .sort();
}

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
  "python-assert-tuple": { severity: "error", description: "Python assert(expr, msg) evaluates a non-empty tuple and always passes" },
  "self-comparison": { severity: "error", description: "Assertion compares a variable/expression to itself and always passes" },
  "playwright-locator-truthiness": { severity: "error", description: "Playwright Locator objects are always truthy/defined; use await expect(locator).toBeVisible() instead" },
};

function parseIgnoredRules(line, directive) {
  const re = directive === "next"
    ? /testlint-ignore-next-line(?:\s+([a-z0-9,-]+))?/
    : /testlint-ignore(?!-next-line)(?:\s+([a-z0-9,-]+))?/;
  const match = line.match(re);
  if (!match) return null;
  if (!match[1]) return new Set(["*"]);
  const parsed = match[1]
    .split(",")
    .map((s) => s.trim())
    .filter((s) => Object.prototype.hasOwnProperty.call(RULES, s));
  return parsed.length > 0 ? new Set(parsed) : new Set(["*"]);
}

function isRuleSuppressed(suppressedSet, rule) {
  return suppressedSet != null && (suppressedSet.has("*") || suppressedSet.has(rule));
}

export function analyzeFile(filePath, content, options = {}) {
  const disabled = new Set(options.disabledRules || []);
  const issues = [];
  const lines = content.split(/\r?\n/);
  const isGo = /_test\.go$/i.test(filePath);
  const isPy = /\.py$/i.test(filePath);

  const add = (rule, severity, line, message, snippet = "", suppressedSet = null) => {
    if (disabled.has(rule) || isRuleSuppressed(suppressedSet, rule)) return;
    issues.push({ file: filePath, rule, severity, line, message, snippet });
  };

  let assertionCount = 0;
  let weakOnlyCount = 0;
  let snapshotOnlyCount = 0;
  let mockCount = 0;
  let nextLineIgnored = null;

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
  const pyAssertTupleRe = /^\s*assert\s*\([^)]*,\s*[^)]+\)\s*(?:#.*)?$/;
  const selfCmpRe = /(?:expect\s*\(\s*([A-Za-z_$][\w$.]*)\s*\)\s*\.\s*(?:toBe|toEqual|toStrictEqual)\s*\(\s*\1\s*\)|\b(?:assert|require)\.Equal\s*\(\s*t\s*,\s*([A-Za-z_][\w.]*)\s*,\s*\2\s*\)|^\s*assert\s+([A-Za-z_][\w.]*)\s*==\s*\3\b)/;
  const playwrightLocatorTruthinessRe = /expect\s*\(\s*[^)]*\.(?:locator|getByRole|getByText|getByLabel|getByPlaceholder|getByAltText|getByTitle|getByTestId)\s*\([^)]*\)\s*\)\s*\.\s*(?:toBeTruthy|toBeDefined|not\.toBeNull|not\.toBeUndefined)\s*\(/;

  lines.forEach((line, idx) => {
    const ln = idx + 1;
    const trimmed = line.trim();
    const pendingNext = nextLineIgnored;
    nextLineIgnored = parseIgnoredRules(line, "next");

    if (assertRe.test(line)) assertionCount++;

    const inlineIgnored = parseIgnoredRules(line, "inline");
    let suppressed = null;
    if (pendingNext || inlineIgnored) {
      suppressed = new Set([...(pendingNext || []), ...(inlineIgnored || [])]);
    }
    if (suppressed && suppressed.has("*")) return;

    if (weakRe.test(line)) weakOnlyCount++;
    if (snapshotRe.test(line)) snapshotOnlyCount++;
    if (mockRe.test(line)) mockCount++;

    if (tautologyRe.test(line)) {
      add("tautological-assertion", "error", ln, "Tautological assertion always passes regardless of implementation", trimmed, suppressed);
    } else if (selfCmpRe.test(line)) {
      add("self-comparison", "error", ln, "Assertion compares a variable to itself and always passes", trimmed, suppressed);
    }
    if (playwrightLocatorTruthinessRe.test(line)) {
      add("playwright-locator-truthiness", "error", ln, "Playwright Locator objects are always truthy/defined; use await expect(locator).toBeVisible() instead", trimmed, suppressed);
    }
    if (focusedRe.test(line)) {
      add("focused-test", "error", ln, "Focused test (.only/fit/fdescribe) skips other tests in CI", trimmed, suppressed);
    }
    if (skipRe.test(line)) {
      add("skipped-test", "warn", ln, "Skipped test left in suite", trimmed, suppressed);
    }
    if (sleepRe.test(line)) {
      add("hardcoded-sleep", "warn", ln, "Hardcoded sleep/waitForTimeout introduces CI flakiness", trimmed, suppressed);
    }
    if (swallowedCatchRe.test(line)) {
      add("swallowed-error", "error", ln, "Empty catch/except block swallows failures inside test", trimmed, suppressed);
    }
    if (isPy && barePytestRaisesRe.test(line)) {
      add("bare-pytest-raises", "warn", ln, "Broad pytest.raises(Exception) without specific exception type or match=", trimmed, suppressed);
    }
    if (isPy && pyAssertTupleRe.test(line)) {
      add("python-assert-tuple", "error", ln, "Python assert(expr, msg) evaluates a non-empty tuple and always passes; drop parentheses", trimmed, suppressed);
    }
    if (isGo && goIgnoredErrRe.test(line) && !/^\s*\/\//.test(line)) {
      add("go-ignored-error", "warn", ln, "Go test ignores return value/error with `_`; assert error explicitly", trimmed, suppressed);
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

export function normalizePath(filePath, cwd = process.cwd()) {
  const rel = path.isAbsolute(filePath) ? path.relative(cwd, filePath) : filePath;
  return rel.split(path.sep).join("/");
}

export function issueFingerprint(issue, cwd = process.cwd()) {
  return `${normalizePath(issue.file, cwd)}::${issue.rule}::${issue.snippet || ""}`;
}

export function createBaseline(issues, cwd = process.cwd()) {
  const rawCounts = new Map();
  for (const issue of issues) {
    const key = issueFingerprint(issue, cwd);
    rawCounts.set(key, (rawCounts.get(key) || 0) + 1);
  }
  const counts = {};
  for (const key of [...rawCounts.keys()].sort()) {
    counts[key] = rawCounts.get(key);
  }
  return { version: 1, counts };
}

export function filterWithBaseline(issues, baseline, cwd = process.cwd()) {
  const budget = new Map(Object.entries((baseline && baseline.counts) || {}));
  const remaining = [];
  let suppressedCount = 0;

  for (const issue of issues) {
    const key = issueFingerprint(issue, cwd);
    const left = budget.get(key) || 0;
    if (left > 0) {
      budget.set(key, left - 1);
      suppressedCount++;
    } else {
      remaining.push(issue);
    }
  }
  return { remaining, suppressedCount };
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

export function loadConfig(cwd = process.cwd(), explicitPath = "") {
  const cfgPath = explicitPath ? path.resolve(cwd, explicitPath) : path.join(cwd, ".testlintrc.json");
  if (!fs.existsSync(cfgPath)) {
    if (explicitPath) throw new Error(`config file not found: ${explicitPath}`);
    return {};
  }
  const raw = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
  return {
    strict: Boolean(raw.strict),
    disable: Array.isArray(raw.disable) ? raw.disable.map(String) : [],
    baseline: typeof raw.baseline === "string" ? raw.baseline : "",
    ignore: Array.isArray(raw.ignore) ? raw.ignore.map(String) : [],
  };
}

export function applyIgnorePatterns(files, ignorePatterns = [], cwd = process.cwd()) {
  if (!ignorePatterns || ignorePatterns.length === 0) return files;
  return files.filter((f) => {
    const rel = normalizePath(f, cwd);
    return !ignorePatterns.some((pat) => rel.includes(pat));
  });
}
