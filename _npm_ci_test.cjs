const { execSync } = require("child_process");
const path = require("path");

const repoRoot = path.join(__dirname, "..", "..", "..", "..", "..");
// Navigate from _npm_ci_test.cjs location to repo root
// _npm_ci_test.cjs is at c:\Users\Ma$e\Desktop\aivis\aivis\_npm_ci_test.cjs
// So parent of parent = c:\
// We need c:\Users\Ma$e\Desktop\aivis\aivis
const targetDir = path.dirname(__dirname); // = c:\Users\Ma$e\Desktop\aivis\aivis

console.log("Script location:", __filename);
console.log("Target directory:", targetDir);
console.log("Directory exists:", require("fs").existsSync(targetDir));

try {
  console.log("Running: npm ci --include=optional");
  const result = execSync("npm ci --include=optional", {
    cwd: targetDir,
    stdio: "inherit",
    env: { ...process.env },
  });
  console.log("Exit code:", result);
} catch (err) {
  console.log("Exit code:", err.status);
}
