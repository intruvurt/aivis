var r = require("fs");
var path = require("path");

function deep(d) {
  var items = r.readdirSync(d);
  items.forEach(function (i) {
    var fp = path.join(d, i);
    var s = r.statSync(fp);
    if (s.isDirectory()) {
      console.log("DIR:" + fp);
      deep(fp);
    } else {
      console.log("FILE:" + fp + (i.endsWith(".html") ? " [HTML]" : ""));
    }
  });
}

deep("client/dist");
