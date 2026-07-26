const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");

const distDir = path.resolve(__dirname, "server/dist");
const errors = [];

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full);
    } else if (entry.name.endsWith(".js")) {
      try {
        execSync(`node --check "${full}"`, {
          stdio: "pipe",
          encoding: "utf8",
          timeout: 10000,
        });
      } catch (e) {
        errors.push({
          file: full,
          err: (e.stderr || e.stdout || e.message || "").toString(),
        });
      }
    }
  }
}

walk(distDir);
if (errors.length === 0) {
  console.log("ALL_OK");
} else {
  console.log(`FOUND_${errors.length}_ERRORS`);
  for (const e of errors) {
    console.log("---");
    console.log("FILE:", e.file);
    console.log("ERR:", e.err.split("\n").slice(0, 5).join("\n"));
  }
}
