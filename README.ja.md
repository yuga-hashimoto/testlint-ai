# testlint-ai

**AIが生成した「テストしてる風（Test Theater）」コードを CI や pre-commit で自動摘発するゼロ依存リンター**です。

空アサーション、`expect(true).toBe(true)` のような恒真テスト、握りつぶされた `catch {}`、`waitForTimeout` のハードコード、過剰モックを JS/TS・Python・Go 横断で即座に検知します。

## 使い方

```bash
npx github:yuga-hashimoto/testlint-ai . --strict
```

## ライセンス

MIT
