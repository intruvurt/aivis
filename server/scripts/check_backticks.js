const fs = require("fs");
const path = require("path");
function walk(dir) {
  const entries = fs.readdirSync(dir);
  for (const e of entries) {
    const p = path.join(dir, e);
    const stat = fs.statSync(p);
    if (stat.isDirectory()) walk(p);
    else if (p.endsWith(".ts") || p.endsWith(".js")) {
      try {
        const s = fs.readFileSync(p, "utf8");
        const count = (s.match(/`/g) || []).length;
        if (count % 2 !== 0) console.log(p + ": " + count + " backticks");
      } catch (err) {
        console.error("err reading", p, err.message);
      }
    }
  }
}
walk("server/src");
