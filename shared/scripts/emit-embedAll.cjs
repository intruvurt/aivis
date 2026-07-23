const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const src = path.join(root, "src", "services", "embedAll.ts");
const outDir = path.join(root, "dist", "services");
if (!fs.existsSync(src)) {
  console.warn("[emit-embedAll] source not found:", src);
  process.exit(0);
}
const txt = fs.readFileSync(src, "utf8");
let js = txt;

// Remove TypeScript-only declarations: `export type` and `export interface` blocks
js = js.replace(/export type[\s\S]*?;\s*/g, "");
js = js.replace(/export interface[\s\S]*?}\s*/g, "");

// Remove type annotations like `: string`, `: number[]`, `: Promise<...>`
js = js.replace(/:\s*Promise<[^>]+>/g, "");
js = js.replace(/:\s*[^=;,)\n]+(?=[,;)\n])/g, "");

// Remove `as Type` casts
js = js.replace(/\s+as\s+[^\n;,)]+/g, "");

// Remove TypeScript interfaces leftover (defensive)
js = js.replace(/interface\s+[^\{]+\{[\s\S]*?\}/g, "");

// Ensure export default remains
js = js.replace(/export default\s+embedAll;?/g, "export default embedAll;");

// Minimal cleanup: remove multiple blank lines
js = js.replace(/\n{3,}/g, "\n\n");

if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });
const outJs = path.join(outDir, "embedAll.js");
fs.writeFileSync(outJs, js, "utf8");
console.log("[emit-embedAll] wrote", outJs);

// Emit a lightweight d.ts based on known types
const dts = `export type EmbeddingProvider = 'gemini' | 'voyage' | 'nemotron' | 'openai';

export interface CitationEmbeddingSet { gemini?: number[]; voyage?: number[]; nemotron?: number[]; openai?: number[] }

export const MODEL_REGISTRY: Record<EmbeddingProvider, string>;

export function embedAll(text: string): Promise<CitationEmbeddingSet>;

export default embedAll;
`;
fs.writeFileSync(path.join(outDir, "embedAll.d.ts"), dts, "utf8");
console.log("[emit-embedAll] wrote", path.join(outDir, "embedAll.d.ts"));
