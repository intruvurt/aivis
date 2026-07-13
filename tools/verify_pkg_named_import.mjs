// Try importing the package specifier '@aivis/shared-types'
import("@aivis/shared-types")
  .then((m) => {
    const keys = Object.keys(m).filter((k) => k.includes("TOOL"));
    console.log("PKG_RESOLVE_OK", JSON.stringify(keys, null, 2));
  })
  .catch((e) => {
    console.error("PKG_RESOLVE_ERROR", e && e.message ? e.message : e);
    process.exit(1);
  });
