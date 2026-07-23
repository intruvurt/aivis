// Lightweight re-export wrapper for GSC module internals.
// Consumers may import from `server/src/services/gscService` to avoid
// referencing modules/gsc-intelligence directly and to provide a stable
// service entrypoint for future refactors.

export * from '../modules/gsc-intelligence/gsc.service.js';
