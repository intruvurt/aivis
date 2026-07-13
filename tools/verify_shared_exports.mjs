// Simple verifier to import built shared package and show TOOL* exports
import("../shared/dist/index.js")
  .then((m) => {
    const keys = Object.keys(m).filter((k) => k.includes("TOOL"));
    console.log(JSON.stringify(keys, null, 2));
  })
  .catch((e) => {
    console.error("IMPORT_ERROR", e && e.message ? e.message : e);
    process.exit(1);
  });
