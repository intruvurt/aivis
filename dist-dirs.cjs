"use strict";
const fs = require("fs");
const path = require("path");
const distDir = "c:/Users/Ma$e/Desktop/aivis/aivis/client/dist";
const entries = fs.readdirSync(distDir, { withFileTypes: true });
const dirs = entries
  .filter((e) => e.isDirectory())
  .map((e) => e.name)
  .sort();
console.log("Directories in dist:");
dirs.forEach((d) => console.log(" ", d));
const spaRoutes = [
  "app",
  "scan",
  "auth",
  "pricing",
  "about",
  "analyze",
  "dashboard",
  "settings",
  "billing",
  "notifications",
];
console.log(
  "\nSPA routes present:",
  spaRoutes.filter((r) => dirs.includes(r)),
);
