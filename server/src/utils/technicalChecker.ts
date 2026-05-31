import { buildEvidence } from "./evidence.js";

/**
 * Stage 5: Technical Checks - Evaluate technical SEO signals
 */
type TechnicalData = {
  canonical: { present: boolean; correct: boolean };
  redirects: { hasRedirects: boolean; count: number };
  https: { enforced: boolean };
  compression: { enabled: boolean };
  caching: { configured: boolean };
  viewport: { present: boolean };
  hreflang: { present: boolean; count: number };
  openGraph: { present: boolean; tags: string[] };
  twitterCards: { present: boolean; tags: string[] };
  meta: { titleLength: number; descriptionLength: number };
  schema: {
    present: boolean;
    types: string[];
    type: string | null;
    hasName: boolean;
    hasDescription: boolean;
    hasSameAs: boolean;
    hasFaqSchema: boolean;
    hasDateModified: boolean;
  };
};

const flattenJsonLd = (value: unknown): Record<string, unknown>[] => {
  if (!value) return [];
  if (Array.isArray(value)) return value.flatMap(flattenJsonLd);
  if (typeof value !== "object") return [];

  const record = value as Record<string, unknown>;
  const graph = Array.isArray(record["@graph"]) ? flattenJsonLd(record["@graph"]) : [];
  return [record, ...graph];
};

const schemaTypeNames = (record: Record<string, unknown>): string[] => {
  const rawType = record["@type"];
  if (Array.isArray(rawType)) return rawType.map((type) => String(type));
  if (rawType) return [String(rawType)];
  return ["Unknown"];
};

export const performTechnicalChecks = (crawlData: any, extractedData: any, url: string) => {
  const evidence: unknown[] = [];
  const technicalData: TechnicalData = {
    canonical: { present: false, correct: false },
    redirects: { hasRedirects: false, count: 0 },
    https: { enforced: false },
    compression: { enabled: false },
    caching: { configured: false },
    viewport: { present: false },
    hreflang: { present: false, count: 0 },
    openGraph: { present: false, tags: [] },
    twitterCards: { present: false, tags: [] },
    meta: { titleLength: 0, descriptionLength: 0 },
    schema: {
      present: false,
      types: [],
      type: null,
      hasName: false,
      hasDescription: false,
      hasSameAs: false,
      hasFaqSchema: false,
      hasDateModified: false
    }
  };

  try {
    // Check canonical correctness
    if (extractedData.links.canonical) {
      technicalData.canonical.present = true;
      const parsedUrl = new URL(url);
      const parsedCanonical = new URL(extractedData.links.canonical, url);
      
      if (parsedCanonical.href === parsedUrl.href) {
        technicalData.canonical.correct = true;
        evidence.push(buildEvidence({
          proof: `Canonical URL matches current URL: ${extractedData.links.canonical}`,
          source: url,
          verifiedBy: "Canonical Validator",
          description: "Canonical link is correctly self-referencing"
        }));
      } else {
        evidence.push(buildEvidence({
          proof: `Canonical URL differs: ${extractedData.links.canonical}`,
          source: url,
          verifiedBy: "Canonical Validator",
          description: "Canonical link points to different URL"
        }));
      }
    } else {
      evidence.push(buildEvidence({
        proof: null,
        source: url,
        description: "No canonical link tag present"
      }));
    }

    // Check redirect consistency
    if (crawlData.redirectChain && crawlData.redirectChain.length > 0) {
      technicalData.redirects.hasRedirects = true;
      technicalData.redirects.count = crawlData.redirectChain[0].count;
      evidence.push(buildEvidence({
        proof: `${technicalData.redirects.count} redirect(s) in chain`,
        source: url,
        verifiedBy: "HTTP Client",
        description: `Final URL: ${crawlData.redirectChain[0].finalUrl}`
      }));
    } else {
      evidence.push(buildEvidence({
        proof: "No redirects detected",
        source: url,
        verifiedBy: "HTTP Client",
        description: "Page loads directly without redirects"
      }));
    }

    // Check HTTPS enforcement
    const parsedUrl = new URL(url);
    if (parsedUrl.protocol === "https:") {
      technicalData.https.enforced = true;
      evidence.push(buildEvidence({
        proof: "HTTPS protocol in use",
        source: url,
        verifiedBy: "Protocol Checker",
        description: "Site uses secure HTTPS connection"
      }));
    } else {
      evidence.push(buildEvidence({
        proof: null,
        source: url,
        description: "Site not using HTTPS"
      }));
    }

    // Check compression
    if (crawlData.headers["content-encoding"]) {
      technicalData.compression.enabled = true;
      evidence.push(buildEvidence({
        proof: `Compression enabled: ${crawlData.headers["content-encoding"]}`,
        source: url,
        verifiedBy: "HTTP Headers",
        description: "Content compression is active"
      }));
    } else {
      evidence.push(buildEvidence({
        proof: null,
        source: url,
        description: "No content-encoding header found"
      }));
    }

    // Check cache headers
    if (crawlData.headers["cache-control"] || crawlData.headers["expires"]) {
      technicalData.caching.configured = true;
      evidence.push(buildEvidence({
        proof: `Cache headers present: ${crawlData.headers["cache-control"] || crawlData.headers["expires"]}`,
        source: url,
        verifiedBy: "HTTP Headers",
        description: "Caching directives configured"
      }));
    } else {
      evidence.push(buildEvidence({
        proof: null,
        source: url,
        description: "No cache-control or expires headers found"
      }));
    }

    // Check viewport meta
    if (extractedData.metaTags["viewport"]) {
      technicalData.viewport.present = true;
      evidence.push(buildEvidence({
        proof: `Viewport meta: ${extractedData.metaTags["viewport"]}`,
        source: url,
        verifiedBy: "Meta Tag Parser",
        description: "Mobile viewport configured"
      }));
    } else {
      evidence.push(buildEvidence({
        proof: null,
        source: url,
        description: "No viewport meta tag found"
      }));
    }

    // Check hreflang
    if (extractedData.links.alternate.length > 0) {
      technicalData.hreflang.present = true;
      technicalData.hreflang.count = extractedData.links.alternate.length;
      evidence.push(buildEvidence({
        proof: `${technicalData.hreflang.count} hreflang alternate(s) found`,
        source: url,
        verifiedBy: "Link Parser",
        description: "International/alternate versions declared"
      }));
    } else {
      evidence.push(buildEvidence({
        proof: null,
        source: url,
        description: "No hreflang alternate links found"
      }));
    }

    // Check deterministic metadata lengths used by rule-based scorers
    technicalData.meta.titleLength = typeof extractedData.title === "string" ? extractedData.title.trim().length : 0;
    const metaDescription = typeof extractedData.metaTags?.description === "string"
      ? extractedData.metaTags.description.trim()
      : "";
    technicalData.meta.descriptionLength = metaDescription.length;
    evidence.push(buildEvidence({
      proof: `Title length: ${technicalData.meta.titleLength}; meta description length: ${technicalData.meta.descriptionLength}`,
      source: url,
      verifiedBy: "Meta Tag Parser",
      description: "Deterministic metadata lengths measured for scoring"
    }));

    // Check Open Graph tags
    const ogTags = Object.keys(extractedData.metaTags).filter(key => key.startsWith("og:"));
    if (ogTags.length > 0) {
      technicalData.openGraph.present = true;
      technicalData.openGraph.tags = ogTags;
      evidence.push(buildEvidence({
        proof: `${ogTags.length} Open Graph tag(s): ${ogTags.join(", ")}`,
        source: url,
        verifiedBy: "Meta Tag Parser",
        description: "Open Graph metadata present for social sharing"
      }));
    } else {
      evidence.push(buildEvidence({
        proof: null,
        source: url,
        description: "No Open Graph tags found"
      }));
    }

    // Check Twitter Cards
    const twitterTags = Object.keys(extractedData.metaTags).filter(key => key.startsWith("twitter:"));
    if (twitterTags.length > 0) {
      technicalData.twitterCards.present = true;
      technicalData.twitterCards.tags = twitterTags;
      evidence.push(buildEvidence({
        proof: `${twitterTags.length} Twitter Card tag(s): ${twitterTags.join(", ")}`,
        source: url,
        verifiedBy: "Meta Tag Parser",
        description: "Twitter Card metadata present"
      }));
    } else {
      evidence.push(buildEvidence({
        proof: null,
        source: url,
        description: "No Twitter Card tags found"
      }));
    }

    // Check Schema/JSON-LD with deterministic entity-readiness flags
    const schemaRecords = flattenJsonLd(extractedData.jsonLd);
    if (schemaRecords.length > 0) {
      technicalData.schema.present = true;
      technicalData.schema.types = schemaRecords.flatMap(schemaTypeNames);
      technicalData.schema.type = technicalData.schema.types.find((type) => type !== "Unknown") || null;
      technicalData.schema.hasName = schemaRecords.some((ld) => typeof ld.name === "string" && ld.name.trim().length > 0);
      technicalData.schema.hasDescription = schemaRecords.some((ld) => typeof ld.description === "string" && ld.description.trim().length > 0);
      technicalData.schema.hasSameAs = schemaRecords.some((ld) => Array.isArray(ld.sameAs) && ld.sameAs.length > 0);
      technicalData.schema.hasFaqSchema = technicalData.schema.types.some((type) => /FAQPage|Question/i.test(type));
      technicalData.schema.hasDateModified = schemaRecords.some((ld) => typeof ld.dateModified === "string" && ld.dateModified.trim().length > 0);
      evidence.push(buildEvidence({
        proof: `${schemaRecords.length} schema record(s): ${technicalData.schema.types.join(", ")}; name=${technicalData.schema.hasName}; description=${technicalData.schema.hasDescription}; sameAs=${technicalData.schema.hasSameAs}`,
        source: url,
        verifiedBy: "JSON-LD Parser",
        description: "Structured data and entity readiness signals measured without model inference"
      }));
    } else {
      evidence.push(buildEvidence({
        proof: null,
        source: url,
        description: "No structured data (JSON-LD) found"
      }));
    }

  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    evidence.push(buildEvidence({
      proof: null,
      source: url,
      description: `Technical checks error: ${message}`
    }));
  }

  return { evidence, technicalData };
};
