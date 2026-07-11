import("@aivis/shared-types/server")
  .then(() => console.log("RESOLVED"))
  .catch((e) => {
    console.error("ERR", e && e.message ? e.message : e);
    process.exit(1);
  });
