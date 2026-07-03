import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
/**
 * @typedef {Object} AIVISCompilerConfig
 * @property {string} url - Base URL (e.g. https://aivis.biz)
 * @property {string} org - Organization name
 * @property {string} [routesPath] - Path to routes.json
 * @property {string} [publicDir] - Public directory
 * @property {string} [outDir] - Output directory
 */

/** @type {import('@aivis/shared-types').RetrievalSpine} */
const RETRIEVAL_SPINE = {
  core: "AI search visibility, entity resolution and citation behavior in generative answer engines",
  concepts: [
    "AI visibility",
    "entity resolution",
    "citation behavior",
    "answer engine interpretation",
    "semantic disambiguation",
  ],
};

/**
 * Vite plugin that injects route-aware JSON-LD schema + meta tags
 * and protects sitemap XML integrity.
 *
 * @param {AIVISCompilerConfig} config
 */
export default function AIVISSitemapCompiler(config) {
  /** @type {Array<any> | null} */
  let routes = null;

  return {
    name: "vite-aivis-sitemap-compiler",

    configResolved() {
      if (config.routesPath) {
        routes = loadRoutes(config.routesPath);
      }
    },

    transformIndexHtml(html, ctx) {
      const route = ctx.path || "/";
      const type = classifyRoute(route, routes);
      return injectSchemaAndMeta(html, route, type, config);
    },

    buildEnd() {
      console.log(
        `[AIVISSitemapCompiler] Build complete. Retrieval spine injected.`,
      );
    },

    closeBundle() {
      runSitemapIntegrityCheck(config);
    },
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Helper Functions
// ─────────────────────────────────────────────────────────────────────────────

function loadRoutes(routesPath) {
  try {
    if (!fs.existsSync(routesPath)) {
      console.warn(
        `[AIVISSitemapCompiler] routes.json not found at ${routesPath}`,
      );
      return null;
    }
    return JSON.parse(fs.readFileSync(routesPath, "utf-8"));
  } catch (err) {
    console.error(
      `[AIVISSitemapCompiler] Failed to load routes.json:`,
      err.message,
    );
    return null;
  }
}

function classifyRoute(routePath, routesConfig) {
  if (!routesConfig) {
    // Fallback logic
    if (routePath === "/" || routePath === "") return "home";
    if (routePath.includes("/blog")) return "blog";
    if (routePath.includes("/docs")) return "docs";
    if (routePath.includes("/dataset")) return "dataset";
    if (routePath.includes("/terms") || routePath.includes("/ontology"))
      return "ontology";
    return "page";
  }

  for (const route of routesConfig) {
    const pattern = route.path.replace(/\*/g, "[^/]*");
    const regex = new RegExp(`^${pattern}$`);
    if (regex.test(routePath)) {
      return route.type || "page";
    }
  }
  return "page";
}

function generateSchema(route, type, config) {
  const baseUrl = config.url.replace(/\/$/, "");
  const pageUrl = baseUrl + route;

  const org = {
    "@type": "Organization",
    "@id": `${baseUrl}#org`,
    name: config.org,
    url: baseUrl,
    description: RETRIEVAL_SPINE.core,
    knowsAbout: RETRIEVAL_SPINE.concepts,
  };

  const website = {
    "@type": "WebSite",
    "@id": `${baseUrl}#site`,
    url: baseUrl,
    name: config.org,
    about: RETRIEVAL_SPINE.core,
  };

  const page = {
    "@type": "WebPage",
    url: pageUrl,
    isPartOf: { "@id": `${baseUrl}#site` },
    about: RETRIEVAL_SPINE.core,
  };

  switch (type) {
    case "home":
      return {
        "@context": "https://schema.org",
        "@graph": [org, website, page],
      };

    case "blog":
      return {
        "@context": "https://schema.org",
        "@graph": [
          org,
          website,
          {
            ...page,
            "@type": "BlogPosting",
            headline: "AI Visibility Insights",
          },
        ],
      };

    case "docs":
      return {
        "@context": "https://schema.org",
        "@graph": [
          org,
          website,
          { ...page, "@type": "TechArticle", headline: "System Documentation" },
        ],
      };

    case "dataset":
      return {
        "@context": "https://schema.org",
        "@graph": [
          org,
          website,
          {
            "@type": "Dataset",
            name: "AIVIS Structured Signals",
            description: RETRIEVAL_SPINE.core,
            creator: { "@id": `${baseUrl}#org` },
          },
        ],
      };

    case "ontology":
      return {
        "@context": "https://schema.org",
        "@graph": [
          org,
          website,
          {
            "@type": "DefinedTermSet",
            name: "AI Visibility Ontology",
            hasDefinedTerm: RETRIEVAL_SPINE.concepts.map((name) => ({
              "@type": "DefinedTerm",
              name,
            })),
          },
        ],
      };

    default:
      return {
        "@context": "https://schema.org",
        "@graph": [org, website, page],
      };
  }
}

function injectSchemaAndMeta(html, route, type, config) {
  const schema = generateSchema(route, type, config);
  const baseUrl = config.url.replace(/\/$/, "");

  const metaTags = `
    <title>${config.org}</title>
    <meta name="description" content="${RETRIEVAL_SPINE.core}">
    <link rel="canonical" href="${baseUrl + route}">
    <meta property="og:title" content="${config.org}">
    <meta property="og:description" content="${RETRIEVAL_SPINE.core}">
    <meta property="og:url" content="${baseUrl + route}">
  `;

  const jsonLd = `<script type="application/ld+json">\n${JSON.stringify(schema, null, 2)}\n</script>`;

  return html.replace("</head>", `${metaTags}\n    ${jsonLd}\n  </head>`);
}

function runSitemapIntegrityCheck(config) {
  const publicDir = config.publicDir || "public";
  const outDir = config.outDir || "dist";
  const dirs = [publicDir, outDir];

  const htmlPattern = /<(div|script|style|iframe|form)\b/i;
  let checked = 0;
  let violations = 0;

  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;

    const xmlFiles = fs.readdirSync(dir).filter((f) => f.endsWith(".xml"));

    for (const file of xmlFiles) {
      const filePath = path.join(dir, file);
      try {
        const content = fs.readFileSync(filePath, "utf-8");
        checked++;
        if (htmlPattern.test(content)) {
          console.error(
            `[AIVISSitemapCompiler] HTML injection detected in: ${filePath}`,
          );
          violations++;
        }
      } catch (_) {}
    }
  }

  if (checked > 0) {
    console.log(
      `[AIVISSitemapCompiler] Sitemap check: ${checked} files, ${violations} violation(s)`,
    );
  }

  if (violations > 0) {
    throw new Error(
      `Sitemap integrity check failed with ${violations} violation(s).`,
    );
  }
}
