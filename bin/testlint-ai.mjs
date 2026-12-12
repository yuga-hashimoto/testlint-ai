#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { collectTestFiles, analyzeFile, toSarif } from "../src/analyzer.mjs";

const args = process.argv.slice(2);
let format = "text";
let strict = false;
let disabledRules = [];
const targets = [];

for (let i = 0; i < args.length; i++) {
  if (args[i] === "--format" && args[i + 1]) format = args[++i];
  else if (args[i] === "--strict") strict = true;
  else if (args[i] === "--disable" && args[i + 1]) {
    disabledRules = disabledRules.concat(args[++i].split(",").map((s) => s.trim()).filter(Boolean));
  } else if (args[i] === "--help" || args[i] === "-h") {
    console.log(`testlint-ai — Catch AI-generated test theater in CI & pre-commit

Usage:
  testlint-ai [paths...] [--format text|json|github|sarif] [--strict] [--disable rule1,rule2]
`);
    process.exit(0);
  } else {
    targets.push(args[i]);
  }
}

const scanTargets = targets.length > 0 ? targets : ["."];
const files = scanTargets.flatMap((t) => collectTestFiles(path.resolve(t)));
const reports = files.map((f) => analyzeFile(f, fs.readFileSync(f, "utf8"), { disabledRules }));
const allIssues = reports.flatMap((r) => r.issues);
const errors = allIssues.filter((i) => i.severity === "error");
const warns = allIssues.filter((i) => i.severity === "warn");

if (format === "json") {
  console.log(JSON.stringify({ filesScanned: files.length, errors: errors.length, warnings: warns.length, issues: allIssues }, null, 2));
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
  console.log(`\ntestlint-ai: scanned ${files.length} test file(s) — ${errors.length} error(s), ${warns.length} warning(s)`);
}

if (errors.length > 0 || (strict && warns.length > 0)) {
  process.exit(1);
}
