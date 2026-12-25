#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import {
  collectTestFiles,
  collectDiffTestFiles,
  analyzeFile,
  toSarif,
  createBaseline,
  filterWithBaseline,
  loadConfig,
  applyIgnorePatterns,
} from "../src/analyzer.mjs";

const pkg = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const args = process.argv.slice(2);
let format = "text";
let strictFlag = false;
let disabledRules = [];
let baselinePath = "";
let updateBaselinePath = "";
let diffBase = "";
let stagedOnly = false;
let configPath = "";
const targets = [];

for (let i = 0; i < args.length; i++) {
  if (args[i] === "--format" && args[i + 1]) format = args[++i];
  else if (args[i] === "--strict") strictFlag = true;
  else if (args[i] === "--disable" && args[i + 1]) {
    disabledRules = disabledRules.concat(args[++i].split(",").map((s) => s.trim()).filter(Boolean));
  } else if (args[i] === "--baseline" && args[i + 1]) {
    baselinePath = args[++i];
  } else if (args[i] === "--update-baseline" && args[i + 1]) {
    updateBaselinePath = args[++i];
  } else if (args[i] === "--diff" && args[i + 1]) {
    diffBase = args[++i];
  } else if (args[i] === "--staged") {
    stagedOnly = true;
  } else if (args[i] === "--config" && args[i + 1]) {
    configPath = args[++i];
  } else if (args[i] === "--version" || args[i] === "-v") {
    console.log(`testlint-ai ${pkg.version}`);
    process.exit(0);
  } else if (args[i] === "--help" || args[i] === "-h") {
    console.log(`testlint-ai ${pkg.version} — Catch AI-generated test theater in CI & pre-commit

Usage:
  testlint-ai [paths...] [options]

Options:
  --format <text|json|github|sarif>  Output format (default: text)
  --strict                           Fail on warnings as well as errors
  --disable <rule1,rule2>            Disable specific rule IDs
  --config <file>                    Path to .testlintrc.json (auto-loaded from cwd if present)
  --diff <base-ref>                  Scan only test files changed relative to a git ref (e.g. origin/main)
  --staged                           Scan only git-staged test files (ideal for pre-commit hooks)
  --baseline <file>                  Suppress known issues recorded in a baseline JSON file
  --update-baseline <file>           Write current issues to a baseline JSON file and exit 0
  -v, --version                      Print version
  -h, --help                         Print help
`);
    process.exit(0);
  } else {
    targets.push(args[i]);
  }
}

let cfg = {};
try {
  cfg = loadConfig(process.cwd(), configPath);
} catch (err) {
  console.error(`testlint-ai: failed to load config: ${err.message}`);
  process.exit(2);
}

const strict = strictFlag || Boolean(cfg.strict);
disabledRules = [...new Set([...(cfg.disable || []), ...disabledRules])];
if (!baselinePath && cfg.baseline) baselinePath = cfg.baseline;

let files;
if (stagedOnly || diffBase) {
  try {
    files = collectDiffTestFiles(diffBase || "HEAD", process.cwd(), { staged: stagedOnly });
  } catch (err) {
    console.error(`testlint-ai: git diff failed: ${err.message}`);
    process.exit(2);
  }
} else {
  const scanTargets = targets.length > 0 ? targets : ["."];
  files = scanTargets.flatMap((t) => collectTestFiles(path.resolve(t)));
}
files = applyIgnorePatterns(files, cfg.ignore || [], process.cwd());
const reports = files.map((f) => analyzeFile(f, fs.readFileSync(f, "utf8"), { disabledRules }));
let allIssues = reports.flatMap((r) => r.issues);

if (updateBaselinePath) {
  const baseline = createBaseline(allIssues, process.cwd());
  fs.writeFileSync(updateBaselinePath, `${JSON.stringify(baseline, null, 2)}\n`, "utf8");
  console.log(`testlint-ai: wrote baseline with ${allIssues.length} issue(s) to ${updateBaselinePath}`);
  process.exit(0);
}

let suppressedByBaseline = 0;
if (baselinePath) {
  let baseline;
  try {
    baseline = JSON.parse(fs.readFileSync(baselinePath, "utf8"));
  } catch (err) {
    console.error(`testlint-ai: failed to read baseline ${baselinePath}: ${err.message}`);
    process.exit(2);
  }
  const filtered = filterWithBaseline(allIssues, baseline, process.cwd());
  allIssues = filtered.remaining;
  suppressedByBaseline = filtered.suppressedCount;
}

const errors = allIssues.filter((i) => i.severity === "error");
const warns = allIssues.filter((i) => i.severity === "warn");

if (format === "json") {
  console.log(
    JSON.stringify(
      {
        filesScanned: files.length,
        errors: errors.length,
        warnings: warns.length,
        suppressedByBaseline,
        issues: allIssues,
      },
      null,
      2,
    ),
  );
} else if (format === "sarif") {
  console.log(JSON.stringify(toSarif(allIssues, process.cwd()), null, 2));
} else if (format === "github") {
  for (const i of allIssues) {
    const level = i.severity === "error" ? "error" : "warning";
    const rel = path.relative(process.cwd(), i.file).split(path.sep).join("/");
    console.log(`::${level} file=${rel},line=${i.line},title=${i.rule}::${i.message}`);
  }
} else {
  for (const i of allIssues) {
    const rel = path.relative(process.cwd(), i.file);
    console.log(`${rel}:${i.line} [${i.severity.toUpperCase()}] (${i.rule}) ${i.message}`);
  }
  const baselineNote = suppressedByBaseline > 0 ? ` (${suppressedByBaseline} suppressed by baseline)` : "";
  console.log(`\ntestlint-ai: scanned ${files.length} test file(s) — ${errors.length} error(s), ${warns.length} warning(s)${baselineNote}`);
}

if (errors.length > 0 || (strict && warns.length > 0)) {
  process.exit(1);
}
