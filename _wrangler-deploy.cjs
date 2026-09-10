const { spawn } = require("child_process");
const path = require("path");
const fs = require("fs");

const repoRoot = path.resolve(__dirname, "..");
const distPath = path.join(repoRoot, "client", "dist");

const wranglerPath =
  process.platform === "win32"
    ? path.join(repoRoot, "node_modules", ".bin", "wrangler.cmd")
    : path.join(repoRoot, "node_modules", ".bin", "wrangler");

console.log("Repo root:", repoRoot);
console.log("Dist path:", distPath);
console.log("Wrangler path:", wranglerPath);

if (!fs.existsSync(wranglerPath)) {
  console.error("Local Wrangler executable not found:", wranglerPath);
  console.error("Run `npm ci` or `npm install` first.");
  process.exit(1);
}

if (!fs.existsSync(distPath)) {
  console.error("Client dist directory not found:", distPath);
  console.error("Build the client before deploying.");
  process.exit(1);
}

const child = spawn(
  wranglerPath,
  [
    "pages",
    "deploy",
    distPath,
    "--project-name=aivis",
    "--commit-dirty=true",
  ],
  {
    cwd: repoRoot,
    stdio: "inherit",
    shell: false,
  },
);

child.on("error", (error) => {
  console.error("Failed to start Wrangler:", error);
  process.exit(1);
});

child.on("exit", (code, signal) => {
  if (signal) {
    console.error(`Wrangler terminated by signal: ${signal}`);
    process.exit(1);
  }

  console.log("Wrangler exited with code:", code);
  process.exit(code ?? 1);
});