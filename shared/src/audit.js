// Lightweight runtime shim for the `@aivis/shared-types/audit` subpath.
// The authoritative TypeScript types live under `shared/types/` and are
// emitted to `dist/types` during the shared build. This file exists so
// Node ESM resolution has a JS module to point at for subpath imports.
export * from "./audit/evidence.js";
export * from "../types/audit.js";
export default undefined;
