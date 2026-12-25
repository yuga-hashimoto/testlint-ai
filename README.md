# testlint-ai

[![CI](https://github.com/yuga-hashimoto/testlint-ai/actions/workflows/ci.yml/badge.svg)](https://github.com/yuga-hashimoto/testlint-ai/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**Catch AI-generated test theater in CI & pre-commit.**

Over 40% of pull requests now start with AI coding agents—and AI loves shipping tests that pass CI while testing nothing: empty assertions, `expect(true).toBe(true)`, swallowed `catch {}`, `waitForTimeout(2000)`, and over-mocked units. `testlint-ai` is a zero-dependency CLI & GitHub Action that flags these anti-patterns across **JS/TS**, **Python**, and **Go** in milliseconds.

[日本語版 README](README.ja.md)

## Quickstart

```bash
# Run directly with npx
npx github:yuga-hashimoto/testlint-ai .

# Fail on warnings too (recommended for CI)
npx github:yuga-hashimoto/testlint-ai . --strict

# GitHub Actions annotations, SARIF (Code Scanning), or JSON output
npx github:yuga-hashimoto/testlint-ai . --format github
npx github:yuga-hashimoto/testlint-ai . --format sarif > testlint.sarif
npx github:yuga-hashimoto/testlint-ai . --format json

# Disable specific rules
npx github:yuga-hashimoto/testlint-ai . --strict --disable snapshot-only,over-mocking

# Adopt incrementally in an existing repo (suppress legacy issues, fail only on new ones)
npx github:yuga-hashimoto/testlint-ai . --update-baseline .testlint-baseline.json
npx github:yuga-hashimoto/testlint-ai . --strict --baseline .testlint-baseline.json

# Fast PR / pre-commit mode: scan only changed or staged test files
npx github:yuga-hashimoto/testlint-ai --diff origin/main --strict
npx github:yuga-hashimoto/testlint-ai --staged --strict
```

## Inline Suppressions

```ts
// testlint-ignore-next-line hardcoded-sleep
await page.waitForTimeout(500);

expect(true).toBe(true); // testlint-ignore tautological-assertion
```

## Use as a GitHub Action

```yaml
- name: Lint AI-generated tests
  uses: yuga-hashimoto/testlint-ai@v0.4.0
  with:
    path: "."
    strict: "true"
    format: "github" # or "sarif" / "json" / "text"
    baseline: ".testlint-baseline.json" # optional: fail only on new issues
    diff-base: "origin/main"            # optional: scan only PR-changed test files
```

### Upload SARIF to GitHub Code Scanning

```yaml
- name: Run testlint-ai (SARIF)
  run: npx github:yuga-hashimoto/testlint-ai . --format sarif > testlint.sarif || true
- name: Upload SARIF
  uses: github/codeql-action/upload-sarif@v3
  with:
    sarif_file: testlint.sarif
```

## Rules Detected

| Rule | Severity | What It Catches |
| :--- | :--- | :--- |
| `empty-test` | `error` | Test file defines test blocks with zero assertions |
| `tautological-assertion` | `error` | `expect(true).toBe(true)`, `assert True`, `assert 1 == 1` |
| `swallowed-error` | `error` | Empty `catch {}` or `except: pass` hiding failures |
| `focused-test` | `error` | `.only()`, `fit()`, `fdescribe()` skipping the rest of CI |
| `weak-existence-only` | `warn` | Only `toBeDefined()` / `is not None` without behavioral checks |
| `snapshot-only` | `warn` | All assertions are `toMatchSnapshot()` without value checks |
| `over-mocking` | `warn` | Excessive mocks/spies relative to actual assertions |
| `hardcoded-sleep` | `warn` | `page.waitForTimeout`, `time.sleep`, Go `time.Sleep`, raw `setTimeout` promises |
| `skipped-test` | `warn` | `.skip()`, `xit()`, `@pytest.mark.skip`, `t.Skip()` left behind |
| `bare-pytest-raises` | `warn` | `pytest.raises(Exception)` / `BaseException` without specific type or `match=` |
| `go-ignored-error` | `warn` | Go `*_test.go` discarding return/error with `_` instead of asserting it |
| `python-assert-tuple` | `error` | Python `assert(expr, msg)` evaluates a non-empty tuple and always passes |
| `self-comparison` | `error` | Assertion compares a variable/expression to itself (`expect(x).toBe(x)`, `assert x == x`) |
| `playwright-locator-truthiness` | `error` | Playwright `Locator` objects are always truthy/defined; use `await expect(locator).toBeVisible()` instead |

## Project Config (`.testlintrc.json`)

Drop a `.testlintrc.json` in your repository root (auto-loaded, or pass `--config <file>`):

```json
{
  "strict": true,
  "disable": ["snapshot-only"],
  "baseline": ".testlint-baseline.json",
  "ignore": ["tests/fixtures/", "e2e/legacy/"]
}
```

## Related QA & AI-Agent OSS

- [qa-skills](https://github.com/yuga-hashimoto/qa-skills) — 16 QA & test-engineering Agent Skills (with Claude Code Plugin Marketplace support)
- [testslim](https://github.com/yuga-hashimoto/testslim) — Compress verbose Go, Jest, Vitest, Pytest, Cargo, Playwright, Gradle & JUnit test logs by 80–95%
- [mobcli](https://github.com/yuga-hashimoto/mobcli) — Token-efficient Go CLI for Android ADB & iOS Simulator automation

## License

MIT
