const { spawn } = require("child_process");
const path = require("path");

// Resolve the correct path using path.resolve which handles $ correctly
const repoRoot = path.resolve(__dirname, "..");
const distPath = path.join(repoRoot, "client", "dist");

console.log("Repo root:", repoRoot);
console.log("Dist path:", distPath);

const npxPath = path.join(repoRoot, "node_modules", ".bin", "npx");
console.log("npx path:", npxPath);

const child = spawn(
  npxPath,
  [
    "wrangler",
    "pages",
    "deploy",
    distPath,
    "--project-name=aivis",
    "--commit-dirty=true",
  ],
  {
    cwd: repoRoot,
    stdio: "inherit",
  },
);

child.on("exit", (code) => {
  console.log("Wrangler exited with code:", code);
  process.exit(code);
});
