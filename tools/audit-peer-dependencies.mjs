import { spawnSync } from "node:child_process";

const targets = ["client", "server"];
let failures = 0;

for (const target of targets) {
  const result = spawnSync("npm.cmd", ["--prefix", target, "ls", "--all"], {
    encoding: "utf8",
    shell: false,
  });

  const combined = `${result.stdout || ""}\n${result.stderr || ""}`;
  const peerWarnings = combined
    .split(/\r?\n/)
    .filter((line) => /peer dep|peer dependency|requires a peer/i.test(line));

  if (peerWarnings.length > 0) {
    failures += 1;
    console.error(`[deps:peer] ${target}: FAILED`);
    for (const warning of peerWarnings.slice(0, 20)) {
      console.error(`  - ${warning.trim()}`);
    }
    continue;
  }

  console.log(`[deps:peer] ${target}: PASS`);
}

if (failures > 0) {
  process.exitCode = 1;
}
