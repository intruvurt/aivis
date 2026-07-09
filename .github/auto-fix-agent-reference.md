# Auto-fix Agent Reference: Type vs Runtime vs Mixed

Purpose: a short, copyable checklist auto-fix agents can consult when deciding
whether a package/file is type-only, runtime, or mixed — and whether an import
change or codemod is safe to apply without human review.

## 10-second mental check

Answer these quickly before applying automated fixes:

1. Does it export only `type` / `interface` / `declare` / `as const` data, with no functions that run logic?
2. Does it import from Node APIs, the DOM, other packages, or local files with side effects?
3. Does it create objects, classes, or constants that must exist at runtime?
4. Does it rely on `typeof`, `instanceof`, JSON parsing, regex, date math, or validation?
5. Would removing the package break compiled JavaScript, or only remove editor/type safety?
6. Does the package need an emitted `.js` file, or just `.d.ts` files?
7. Are imports used only in `import type` positions?
8. Is the package consumed by runtime code, build-time code, or both?
9. Does its `package.json` expose `main`/`exports` for JS, or only types?
10. Can you imagine `node` executing it directly without TypeScript?

## Fast classification

- **Type-only**: answers to 1, 6, and 7 are mostly _yes_; answers to 2, 3, 4, 10 are _no_.
- **Runtime**: answers to 2, 3, 4, 5, or 10 are _yes_.
- **Mixed**: both sets are true — the package contains type-only exports and value-level runtime exports.

## Practical rule

If a package contains even one value-level export that another package imports at runtime, treat it as **mixed** unless you are _**very**_ sure it never needs emitted JS.

## Quick agent guidance (how to use this file)

- Run the 10-second checks for the target file/package before applying codemods that change runtime imports (e.g. adding `.js` extensions or swapping to `import type`).
- If classification is **type-only**, prefer mapping consumers to the package's `.d.ts` or `dist` declarations rather than changing runtime imports.
- If classification is **mixed**, assume edits may impact runtime and require either (a) a small runtime patch (emit JS), or (b) human review — do NOT blindly convert mixed packages to type-only.
- If unsure, err on the side of _not_ changing runtime import shapes automatically; open a human PR with the suggested change and rationale.

## Example: @aivis/shared-types

- Symptom: imported as `@aivis/shared-types` in runtime code but implemented as a local type tree.
- Diagnosis: **mixed-but-treated-like-type-only** smell. Fixes: ensure consumers reference `dist/index.d.ts` for types and runtime code imports only packages that emit JS.

---

File created to help automated fix agents make safer decisions about import and package edits.
