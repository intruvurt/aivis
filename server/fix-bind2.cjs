const fs = require("fs");
const path = require("path");

const p = path.join(__dirname, "src", "server.ts");
let c = fs.readFileSync(p, "utf8");

const oldL = 'const server = app.listen(HTTP_PORT, "[IP_ADDRESS]", () => {';
const newL =
  'const bindHost = String(process.env.HOST || "[IP_ADDRESS]").trim() || "[IP_ADDRESS]";\r\n' +
  "  const server = app.listen(HTTP_PORT, bindHost, () => {";

if (c.includes(oldL)) {
  c = c.replace(oldL, newL);
  console.log("REPLACED listen");
} else {
  console.log("NOT FOUND listen");
}

const oldLog = "Server running on http://[IP_ADDRESS]:${HTTP_PORT}";
const newLog = "Server running on http://${bindHost}:${HTTP_PORT}";
if (c.includes(oldLog)) {
  c = c.replace(oldLog, newLog);
  console.log("REPLACED log");
} else {
  console.log("NOT FOUND log");
}

fs.writeFileSync(p, c);
console.log("DONE");
