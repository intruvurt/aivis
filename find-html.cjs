var r = require("fs");
var path = require("path");

function deep(d, base) {
  var items = r.readdirSync(d);
  items.forEach(function (i) {
    var fp = path.join(d, i);
    var s = r.statSync(fp);
    if (s.isDirectory()) {
      deep(fp, base || d);
    } else if (i.endsWith(".html")) {
      console.log(fp);
    }
  });
}

deep("client/dist");
