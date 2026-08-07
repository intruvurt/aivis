const fs = require('fs');
const p = 'server/src/server.ts';
let c = fs.readFileSync(p, 'utf8');

// Replace the bind host placeholder using indexOf on a short unique needle.
const needle = 'app.listen(HTTP_PORT, "[IP_ADDRESS]"';
const idx = c.indexOf(needle);
if (idx === -1) {
  console.log('NEEDLE NOT FOUND');
  process.exit(1);
}

// Replace `app.listen(HTTP_PORT, "[IP_ADDRESS]", () => {`
// with `app.listen(HTTP_PORT, bindHost, () => {`
const before = c.slice(0, idx);
const after = c.slice(idx + needle.length);
c = before + 'app.listen(HTTP_PORT, bindHost' + after;

// Insert the bindHost declaration before the `const server = app.listen` line.
const declNeedle = 'function startHttpServer() {';
const declIdx = c.indexOf(declNeedle);
if (declIdx !== -1) {
  const declInsert =
    'function startHttpServer() {\r\n' +
    '  // Bind to all interfaces by default so Railway/container platforms can reach\r\n' +
    '  // the port. Override with HOST (e.g. "[IP_ADDRESS]" for local-only) if needed.\r\n' +
    '  const bindHost = String(process.env.HOST || "[IP_ADDRESS]").trim() || "[IP_ADDRESS]";';
  c = c.slice(0, declIdx) + declInsert + c.slice(declIdx + declNeedle.length);
  console.log('INSERTED bindHost declaration');
} else {
  console.log('declaration needle NOT FOUND');
}

// Fix the log line.
const logNeedle = 'Server running on http://[IP_ADDRESS]:${HTTP_PORT}';
if (c.includes(logNeedle)) {
  c = c.replace(logNeedle, 'Server running on http://${bindHost}:${HTTP_PORT}');
  console.log('REPLACED log line');
} else {
  console.log('log line NOT FOUND');
}

fs.writeFileSync(p, c);
console.log('DONE');
