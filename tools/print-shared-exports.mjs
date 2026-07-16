#!/usr/bin/env node
(async function () {
  try {
    const m = await import("@aivis/shared-types");
    const keys = Object.keys(m).sort();
    console.log("shared-types exports:");
    for (const k of keys) console.log(k);
  } catch (e) {
    console.error(
      "failed to import @aivis/shared-types:",
      e && e.stack ? e.stack : e,
    );
    process.exit(1);
  }
})();
