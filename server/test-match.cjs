const fs = require('fs');
const c = fs.readFileSync('server/src/server.ts', 'utf8');
const i = c.indexOf('app.listen(HTTP_PORT');
console.log('bytes:', JSON.stringify(c.slice(i, i + 45)));
// print char codes
const seg = c.slice(i, i + 45);
let codes = [];
for (let k = 0; k < seg.length; k++) codes.push(seg.charCodeAt(k));
console.log('codes:', codes.join(','));
