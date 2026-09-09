const { execSync } = require("child_process");
const result = execSync("git ls-tree -r 36af6814 --name-only").toString();
const lines = result
  .split("\n")
  .filter(
    (l) =>
      l &&
      (l.startsWith("server/db/migrations/") ||
        l.startsWith("server/migrations/") ||
        l.startsWith("shared/scripts/") ||
        l.startsWith("server/scripts/") ||
        l.startsWith("server/package.json") ||
        l.startsWith("shared/package.json") ||
        l.startsWith("client/package.json") ||
        l.startsWith("railway") ||
        l.startsWith("Dockerfile") ||
        l.includes("vitest.config") ||
        l.includes("tests/") ||
        l.includes(".github/workflows")),
  );
console.log(lines.slice(0, 300).join("\n"));
