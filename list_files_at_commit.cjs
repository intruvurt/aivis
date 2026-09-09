const { execSync } = require("child_process");
const result = execSync("git ls-tree -r 36af6814 --name-only").toString();
const lines = result.split("\n").filter(l => l && (l.startsWith("workers/") || l.startsWith("migrations/") || l.startsWith("infra/") || l.startsWith("config/") || l.startsWith("railway/") || l.startsWith("package.json") || l.startsWith("package-lock.json") || l.startsWith("tsconfig") || l.startsWith("vitest") || l.startsWith("tests/") || l.startsWith(".github/workflows/")));
console.log(lines.slice(0, 200).join("\n"));