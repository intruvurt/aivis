import { promises as fs } from "fs";
import path from "path";

async function fileExists(p) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

async function checkDockerfile(dockerfilePath) {
  const results = [];
  let content;
  try {
    content = await fs.readFile(dockerfilePath, "utf8");
  } catch (e) {
    return [
      { ok: false, message: `Cannot read ${dockerfilePath}: ${e.message}` },
    ];
  }

  const lines = content.split(/\r?\n/).map((l) => l.trim());
  const cmdLine =
    lines.find((l) => l.startsWith("CMD") || l.startsWith("ENTRYPOINT")) || "";
  if (!cmdLine) {
    results.push({
      ok: false,
      message: `No CMD or ENTRYPOINT found in ${dockerfilePath}`,
    });
    return results;
  }

  const match = cmdLine.match(/\[([^\]]+)\]/);
  if (match) {
    const parts = match[1]
      .split(",")
      .map((s) => s.trim().replace(/^"|"$/g, ""));
    for (const p of parts) {
      if (p.endsWith(".js") || p.endsWith(".mjs") || p.includes("server/")) {
        const candidate = path.join(process.cwd(), p);
        const exists = await fileExists(candidate);
        results.push({
          ok: exists,
          message: exists
            ? `Referenced entry ${p} exists`
            : `Referenced entry ${p} missing at ${candidate}`,
        });
      }
    }
  } else {
    results.push({
      ok: true,
      message: `Parsed CMD/ENTRYPOINT line: ${cmdLine}`,
    });
  }

  const expose = lines.find((l) => l.startsWith("EXPOSE")) || "";
  if (!expose) {
    results.push({
      ok: false,
      message: `No EXPOSE directive found in ${dockerfilePath}`,
    });
  } else {
    results.push({ ok: true, message: `Found ${expose}` });
  }

  return results;
}

async function checkHealthEndpoint() {
  const serverPath = path.join(process.cwd(), "server");
  async function walk(dir) {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    let files = [];
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) files = files.concat(await walk(full));
      else if (e.isFile() && /\.(ts|js|mjs)$/i.test(e.name)) files.push(full);
    }
    return files;
  }

  try {
    const files = await walk(serverPath);
    for (const f of files) {
      const c = await fs.readFile(f, "utf8");
      if (
        c.includes("/api/health") ||
        c.includes("'/api/health'") ||
        c.includes('router.get("/api/health"')
      ) {
        return {
          ok: true,
          message: `Found /api/health in ${path.relative(process.cwd(), f)}`,
        };
      }
    }
    return {
      ok: false,
      message: "No /api/health endpoint found in server sources",
    };
  } catch (e) {
    return {
      ok: false,
      message: `Error scanning server sources: ${e.message}`,
    };
  }
}

async function checkEnv(required) {
  const results = [];
  const envPath = path.join(process.cwd(), "server", ".env.example");
  let content = "";
  try {
    content = await fs.readFile(envPath, "utf8");
  } catch (e) {
    return [
      { ok: false, message: `Cannot read server/.env.example: ${e.message}` },
    ];
  }

  for (const v of required) {
    const rx = new RegExp(
      "^" + v.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&") + "\\s*=",
      "m",
    );
    const found = rx.test(content);
    results.push({
      ok: found,
      message: found
        ? `Env ${v} present in .env.example`
        : `Env ${v} MISSING in .env.example`,
    });
  }
  return results;
}

async function main() {
  const failures = [];
  console.log("Checking Dockerfiles...");
  const dockerPaths = [
    path.join(process.cwd(), "ops", "docker", "Dockerfile"),
    path.join(process.cwd(), "python", "Dockerfile"),
  ];
  for (const d of dockerPaths) {
    const res = await checkDockerfile(d);
    for (const r of res) {
      console.log(`${r.ok ? "[OK]" : "[FAIL]"} ${r.message}`);
      if (!r.ok) failures.push(r.message);
    }
  }

  console.log("\nChecking health endpoint...");
  const health = await checkHealthEndpoint();
  console.log(`${health.ok ? "[OK]" : "[FAIL]"} ${health.message}`);
  if (!health.ok) failures.push(health.message);

  console.log("\nChecking required production env variables...");
  const required = [
    "DATABASE_URL",
    "REDIS_URL",
    "JWT_SECRET",
    "STRIPE_SECRET_KEY",
    "OPENAI_API_KEY",
  ];
  const envChecks = await checkEnv(required);
  for (const e of envChecks) {
    console.log(`${e.ok ? "[OK]" : "[FAIL]"} ${e.message}`);
    if (!e.ok) failures.push(e.message);
  }

  if (failures.length) {
    console.error("\nProduction contract checks FAILED.");
    for (const f of failures) console.error("- " + f);
    process.exit(1);
  }
  console.log("\nAll production contract checks passed.");
  process.exit(0);
}

main().catch((e) => {
  console.error("Unhandled error", e);
  process.exit(2);
});
