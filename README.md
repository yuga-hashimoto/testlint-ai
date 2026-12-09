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

# GitHub Actions annotations or JSON output
npx github:yuga-hashimoto/testlint-ai . --format github
npx github:yuga-hashimoto/testlint-ai . --format json
```

## Use as a GitHub Action

```yaml
- name: Lint AI-generated tests
  uses: yuga-hashimoto/testlint-ai@v0.1.0
  with:
    path: "."
    strict: "true"
```

## Rules Detected

| Rule | Severity | What It Catches |
| :--- | :--- | :--- |
| `empty-test` | `error` | Test file defines test blocks with zero assertions |
| `tautological-assertion` | `error` | `expect(true).toBe(true)`, `assert True`, `assert 1 == 1` |
| `swallowed-error` | `error` | Empty `catch {}` or `except: pass` hiding failures |
| `weak-existence-only` | `warn` | Only `toBeDefined()` / `is not None` without behavioral checks |
| `over-mocking` | `warn` | Excessive mocks/spies relative to actual assertions |
| `hardcoded-sleep` | `warn` | `page.waitForTimeout`, `time.sleep`, raw `setTimeout` promises |
| `skipped-test` | `warn` | `.skip()`, `xit()`, `@pytest.mark.skip`, `t.Skip()` left behind |

## License

MIT
