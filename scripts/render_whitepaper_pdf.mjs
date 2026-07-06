#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import url from "node:url";
import process from "node:process";

const __dirname = path.dirname(url.fileURLToPath(import.meta.url));

const argv = process.argv.slice(2);
const opts = Object.fromEntries(
  argv.map((a) => {
    const [k, v] = a.split("=");
    return [k.replace(/^--/, ""), v ?? true];
  }),
);

const targetUrl = opts.url || "http://localhost:4173/white-paper";
const outPath = path.resolve(
  process.cwd(),
  "client",
  "public",
  "aivis-cite-ledger-ai-citation-readiness-white-paper.pdf",
);
const backupDir = path.resolve(process.cwd(), "scripts", "pdf-backups");

async function main() {
  // Lazy import puppeteer to avoid requiring it when not installed
  let puppeteer;
  try {
    puppeteer = await import("puppeteer");
  } catch (err) {
    console.error(
      "puppeteer not installed. Run `npm install puppeteer` at repo root.",
    );
    process.exit(2);
  }

  if (fs.existsSync(outPath)) {
    try {
      fs.mkdirSync(backupDir, { recursive: true });
      const ts = new Date().toISOString().replace(/[:.]/g, "-");
      const backup = path.join(backupDir, `aivis-whitepaper-${ts}.pdf`);
      fs.copyFileSync(outPath, backup);
      console.log("Backed up existing PDF to", backup);
    } catch (e) {
      console.warn("Failed to backup existing PDF:", e.message);
    }
  }

  console.log("Launching headless browser. Target URL:", targetUrl);
  const browser = await puppeteer.launch({
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
  });
  try {
    const page = await browser.newPage();
    // Ensure print styles apply
    await page.emulateMedia({ media: "screen" });

    // Navigate and wait for network idle
    const res = await page.goto(targetUrl, {
      waitUntil: "networkidle0",
      timeout: 120000,
    });
    if (!res || res.status() >= 400) {
      console.warn(
        "Warning: unexpected response status",
        res ? res.status() : "no-response",
      );
    }

    // Give client-side JS a moment to render interactive pieces
    await page.waitForTimeout(1200);

    const pdfOptions = {
      path: outPath,
      format: "A4",
      printBackground: true,
      margin: { top: "20mm", bottom: "20mm", left: "16mm", right: "16mm" },
    };

    console.log("Rendering PDF to", outPath);
    await page.pdf(pdfOptions);
    console.log("PDF written to", outPath);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
