import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { META, OG, TWITTER } from "../client/src/homepage/homepage.contract.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function run() {
  const indexPath = path.resolve(__dirname, "../client/index.html");

  const html = fs.readFileSync(indexPath, "utf8");

  if (!html.includes(META.title)) {
    throw new Error("[Homepage] Title drift detected");
  }

  if (!html.includes(META.description)) {
    throw new Error("[Homepage] Description drift detected");
  }

  console.log("[Homepage] validation passed");
}

run();
