# testlint-ai

**AIが生成した「テストしてる風（Test Theater）」コードを CI や pre-commit で自動摘発するゼロ依存リンター**です。

空アサーション、`expect(true).toBe(true)` のような恒真テスト、`.only` の消し忘れ、握りつぶされた `catch {}`、`waitForTimeout` / `time.Sleep` のハードコード、過剰モック、Python の広すぎる `pytest.raises(Exception)`、Go テストでのエラー握りつぶし（`_, _ = ...`）を JS/TS・Python・Go 横断で即座に検知します。GitHub Actions アノテーションおよび **SARIF 2.1.0（GitHub Code Scanning）** 出力にも対応しています。

## 使い方

```bash
npx github:yuga-hashimoto/testlint-ai . --strict
npx github:yuga-hashimoto/testlint-ai . --format sarif > testlint.sarif
npx github:yuga-hashimoto/testlint-ai . --disable snapshot-only,over-mocking

# 既存リポジトリへの段階導入（既存の問題をベースライン化し、新規のAIテスト劇場だけブロック）
npx github:yuga-hashimoto/testlint-ai . --update-baseline .testlint-baseline.json
npx github:yuga-hashimoto/testlint-ai . --strict --baseline .testlint-baseline.json

# PR 差分・pre-commit 向け高速スキャン（変更・ステージ済みテストファイルのみ検査）
npx github:yuga-hashimoto/testlint-ai --diff origin/main --strict
npx github:yuga-hashimoto/testlint-ai --staged --strict
```

インライン除外は `// testlint-ignore [rule]` および `// testlint-ignore-next-line [rule]` に対応しています。リポジトリルートに `.testlintrc.json` を置くと `strict`・`disable`・`baseline`・`ignore` を自動読み込みします。

## 関連OSS

- [qa-skills](https://github.com/yuga-hashimoto/qa-skills) — QA・テスト設計向け Agent Skills 16種（Claude Code Plugin Marketplace 対応）
- [testslim](https://github.com/yuga-hashimoto/testslim) — 冗長なテストログを80〜95%圧縮する単一GoバイナリCLI
- [mobcli](https://github.com/yuga-hashimoto/mobcli) — Android ADB / iOS Simulator 向けトークン節約CLI

## ライセンス

MIT
