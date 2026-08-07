const fs = require('fs');
const path = require('path');

const p = path.join(__dirname, 'src', 'server.ts');
let c = fs.readFileSync(p, 'utf8');

const oldListen = 'const server = app.listen(HTTP_PORT, "[IP_ADDRESS]", () => {';
const newListen = [
  '  // Bind to all interfaces by default so Railway/container platforms can reach',
  '  // the port. Override with HOST (e.g. "127.0.0.1" for local-only) if needed.',
  '  const bindHost = String(process.env.HOST || "0.0.0.0").trim() || "0.0.0.0";',
  '  const server = app.listen(HTTP_PORT, bindHost, () => {',
].join('\n');

if (c.includes(oldListen)) {
  c = c.replace(oldListen, newListen);
  console.log('REPLACED listen line');
} else {
  console.log('listen line NOT FOUND');
}

const oldLog = 'Server running on http://[IP_ADDRESS]:${HTTP_PORT}';
const newLog = 'Server running on http://${bindHost}:${HTTP_PORT}';
if (c.includes(oldLog)) {
  c = c.replace(oldLog, newLog);
  console.log('REPLACED log line');
} else {
  console.log('log line NOT FOUND');
}

fs.writeFileSync(p, c);
console.log('DONE');
