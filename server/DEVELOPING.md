Developer notes — server

Windows / CI notes

- On Windows use `cmd` with `npm.cmd` to avoid PowerShell variable interpolation issues caused by usernames containing `$`.

Build (Windows CMD):

```
cmd /c npm.cmd --prefix server install
cmd /c npm.cmd --prefix server run build:server
```

Typecheck:

```
cmd /c npm.cmd --prefix server run typecheck
```

Tests (integration-heavy):

- Many tests require external services (Redis, DB, Stripe keys, LLM keys). To run locally, provide the required env vars or run specific unit tests.
- Example (run single test):

```
cmd /c npm.cmd --prefix server run test -- src/tests/smallUnitTest.test.ts
```

`@google/genai` typings:

- A local shim `src/types/shims-google-genai.d.ts` is present to avoid incompatible upstream type declarations. Keep the shim unless you plan to pin a matching `@google/genai` version and remove the shim.

Next recommended steps

- If you're ready, I can create a branch and open a PR with the tsconfig and shared type fixes.
- Optionally: create a CI job to run `npm --prefix server run typecheck` early and gate `npm --prefix server run build:server`.
