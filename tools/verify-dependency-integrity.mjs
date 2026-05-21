import { spawnSync } from "node:child_process";

const targets = ["client", "server"];
let failures = 0;

for (const target of targets) {
  const result = spawnSync(
    "npm.cmd",
    ["--prefix", target, "ls", "--all", "--json"],
    {
      encoding: "utf8",
      shell: false,
    },
  );

  let output = {};
  try {
    output = JSON.parse(result.stdout || "{}");
  } catch {
    console.error(`[deps:integrity] ${target}: failed to parse npm ls output`);
    failures += 1;
    continue;
  }

  const problems = Array.isArray(output.problems) ? output.problems : [];
  const fatalProblems = problems.filter(
    (problem) =>
      typeof problem === "string" &&
      /missing|invalid|extraneous/i.test(problem),
  );

  if (fatalProblems.length > 0) {
    failures += 1;
    console.error(`[deps:integrity] ${target}: FAILED`);
    for (const issue of fatalProblems.slice(0, 20)) {
      console.error(`  - ${issue}`);
    }
    continue;
  }

  console.log(`[deps:integrity] ${target}: PASS`);
}

if (failures > 0) {
  process.exitCode = 1;
}
