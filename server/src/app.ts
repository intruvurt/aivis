import express from 'express';
import cors from 'cors';
import path from 'node:path';
import { fileURLToPath } from 'url';

const app = express();

// ── Basic middleware ─────────────────────────────────────────────────
const allowedOrigins = [
  'https://aivis.biz',
  'https://www.aivis.biz',
  process.env.FRONTEND_URL,
].filter((origin): origin is string => Boolean(origin && origin.trim()));

app.use(cors({
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes(origin)) {
      return callback(null, true);
    }
    return callback(new Error('Not allowed by CORS'));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'X-Workspace-Id'],
}));
app.options(/.*/, cors());
app.use(express.json());

// ── View engine (EJS for server‑side rendering) ────────────────────
const __dirname = path.dirname(fileURLToPath(import.meta.url));
app.set('views', path.join(__dirname, 'templates'));
app.set('view engine', 'ejs');

// ── Serve pre‑rendered static files (client build) ────────────────
// Public app metadata for OAuth / crawler verification.
// Registered early so it is reachable before static or SPA fallbacks.
app.get('/.well-known/app-info', (_req, res) => {
  const siteUrl = String(process.env.FRONTEND_URL || 'https://aivis.biz').replace(/\/+$/, '');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  return res.json({
    name: 'AiVIS Cite Ledger',
    homepage: siteUrl + '/',
    privacy: siteUrl + '/privacy',
    terms: siteUrl + '/terms',
    description: 'AiVIS Cite Ledger — evidence-backed AI visibility and citation analysis platform',
  });
});

app.use(express.static(path.join(__dirname, '..', 'client', 'dist')));

// ── Helper: render a page and inject schema.org JSON‑LD ────────────
function renderWithSchema(
  res: express.Response,
  view: string,
  schema: Record<string, unknown>,
  data: Record<string, unknown> = {}
) {
  return res.render(view, {
    ...data,
    jsonLd: JSON.stringify(schema, null, 2),
  });
}

// ── Schema builders (simplified; extend as needed) ─────────────────
const orgSchema = {
  '@context': 'https://schema.org',
  '@type': 'Organization',
  name: 'AiVIS Cite Ledger',
  url: 'https://aivis.biz',
  logo: 'https://aivis.biz/aivis-logo.webp',
};
const webSiteSchema = {
  '@context': 'https://schema.org',
  '@type': 'WebSite',
  name: 'AiVIS Cite Ledger',
  url: 'https://aivis.biz',
  potentialAction: {
    '@type': 'SearchAction',
    target: 'https://aivis.biz/search?q={search_term_string}',
    'query-input': 'required name=search_term_string',
  },
};

// ── Page routes ────────────────────────────────────────────────────

// Homepage – combines Organization + WebSite
// Serve the static client `index.html` on the root so the home page is publicly
// accessible without login. This ensures Google and other crawlers can read
// the landing page content for OAuth verification and indexing.
app.get('/', (_req, res) => {
  const indexPath = path.join(__dirname, '..', 'client', 'dist', 'index.html');
  return res.sendFile(indexPath);
});

// Ontology definitions: /what-is-:term
app.get('/what-is-:term', (req, res) => {
  const { term } = req.params;
  const schema = {
    '@context': 'https://schema.org',
    '@type': 'DefinedTermSet',
    name: `${term} - AiVIS Cite Ledger Glossary`,
    description: `Definition and explanation of ${term} in the context of AI visibility.`,
    hasDefinedTerm: {
      '@type': 'DefinedTerm',
      name: term,
      termCode: term,
      description: `A concise definition of ${term}.`,
    },
  };
  renderWithSchema(res, 'ontology', schema, { term });
});

// Audit methodology (static tech article)
app.get('/audit-methodology', (_req, res) => {
  const schema = {
    '@context': 'https://schema.org',
    '@type': 'TechArticle',
    headline: 'AiVIS Cite Ledger Audit Methodology',
    description: "How AiVIS Cite Ledger's Cite Ledger evaluates AI citation readiness across 8+ dimensions.",
    author: { '@type': 'Organization', name: 'AiVIS Cite Ledger' },
    datePublished: '2026-06-08',
  };
  renderWithSchema(res, 'audit-dimension', schema, { dimension: 'Audit Methodology' });
});

// Audit dimension pages – each with its own route for clarity
const auditDimensions = [
  'entity-resolution-audit',
  'indexation-audit',
  'semantic-consistency-audit',
  'citation-likelihood-audit',
  'structured-data-audit',
  'distributed-signals-audit',
  'ai-parsability-audit',
  'trust-vectors-audit',
];

auditDimensions.forEach((dimension) => {
  app.get(`/${dimension}`, (_req, res) => {
    const schema = {
      '@context': 'https://schema.org',
      '@type': 'TechArticle',
      headline: dimension.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
      description: `Technical documentation for the ${dimension.replace(/-/g, ' ')} dimension of AI search visibility.`,
      author: { '@type': 'Organization', name: 'AiVIS Cite Ledger' },
    };
    renderWithSchema(res, 'audit-dimension', schema, { dimension });
  });
});

// Blog posts: /why-ai-*, /how-*, and dimension-specific analysis pages
// /why-ai-:slug
app.get('/why-ai-:slug', (req, res) => {
  const { slug } = req.params;
  const schema = {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: `Why AI ${slug.replace(/-/g, ' ')}`,
    author: { '@type': 'Organization', name: 'AiVIS Cite Ledger' },
    datePublished: '2026-03-08',
  };
  renderWithSchema(res, 'blog-post', schema, { pageType: 'why-ai', slug });
});

// /how-:slug
app.get('/how-:slug', (req, res) => {
  const { slug } = req.params;
  const schema = {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: `How to ${slug.replace(/-/g, ' ')}`,
    author: { '@type': 'Organization', name: 'AiVIS Cite Ledger' },
    datePublished: '2026-04-18',
  };
  renderWithSchema(res, 'blog-post', schema, { pageType: 'how', slug });
});

// /:dimension-audit-for-:industry
auditDimensions.forEach((dimension) => {
  app.get(`/${dimension}-for-:industry`, (req, res) => {
    const { industry } = req.params;
    const schema = {
      '@context': 'https://schema.org',
      '@type': 'BlogPosting',
      headline: `${dimension.replace(/-/g, ' ')} for ${industry.replace(/-/g, ' ')}`,
      author: { '@type': 'Organization', name: 'AiVIS Cite Ledger' },
      datePublished: '2026-04-13',
    };
    renderWithSchema(res, 'blog-post', schema, { pageType: 'audit-for', dimension, industry });
  });
});

// Use‑case pages: /for-:useCase
app.get('/for-:useCase', (req, res) => {
  const { useCase } = req.params;
  const schema = {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: `AiVIS Cite Ledger for ${useCase.replace(/-/g, ' ')}`,
    description: `How AiVIS Cite Ledger helps ${useCase.replace(/-/g, ' ')} improve AI search visibility.`,
  };
  renderWithSchema(res, 'static-page', schema, { pageType: 'for', useCase });
});

// Pricing & tier pages (static pages)
const staticPages = [
  'pricing',
  'observer-tier',
  'starter-tier',
  'alignment-tier',
  'signal-tier',
  'scorefix-tier',
];

staticPages.forEach((page) => {
  app.get(`/${page}`, (_req, res) => {
    const schema = {
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      name: page.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
      url: `https://aivis.biz/${page}`,
    };
    renderWithSchema(res, 'static-page', schema, { pageType: page });
  });
});

// Dataset page
app.get('/dataset', (_req, res) => {
  const schema = {
    '@context': 'https://schema.org',
    '@type': 'Dataset',
    name: 'AiVIS Cite Ledger - Citation Dataset',
    description: `Weekly updated AI visibility citation data. Ideal for research and analysis. BRAG- AI guardrail with immutable citation evidence ledger and traceability.`,
    url: 'https://aivis.biz/dataset',
    dateModified: new Date().toISOString().split('T')[0],
  };
  renderWithSchema(res, 'dataset', schema);
});

// SPA fallback: serve client `index.html` for non-API GET requests so the
// client-side router (React Router) can handle paths like `/auth`.
app.use((req, res, next) => {
  // Only handle GET requests that accept HTML and are not API or asset paths
  if (
    req.method === 'GET' &&
    req.headers.accept &&
    req.headers.accept.indexOf('text/html') !== -1 &&
    !req.path.startsWith('/api') &&
    !req.path.startsWith('/.well-known')
  ) {
    const indexPath = path.join(__dirname, '..', 'client', 'dist', 'index.html');
    return res.sendFile(indexPath, (err) => {
      if (err) return next(err);
    });
  }
  return next();
});

// Catch‑all 404 for any other undefined route (non-HTML / API fallback)
app.use((_req, res) => {
  res.status(404).json({ error: 'Not found' });
});

export default app;

