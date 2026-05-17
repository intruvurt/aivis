type GenericRecord = Record<string, unknown>;

export interface GoogleSchemaComplianceSignals {
  jsonLdCount: number;
  schemaTypes: string[];
  hasOrganization: boolean;
  hasWebSite: boolean;
  hasSearchAction: boolean;
  hasFaqPage: boolean;
  hasArticle: boolean;
  hasBreadcrumb: boolean;
  hasProduct: boolean;
  hasOffer: boolean;
  hasAuthor: boolean;
  hasDateModified: boolean;
}

export interface GoogleSchemaComplianceScore {
  score: number;
  grade: 'poor' | 'fair' | 'good' | 'excellent';
  signals: GoogleSchemaComplianceSignals;
  notes: string[];
  computed_at: string;
}

function asRecord(value: unknown): GenericRecord | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as GenericRecord;
}

function toBool(value: unknown): boolean {
  return value === true;
}

function normalizeType(raw: unknown): string {
  return String(raw || '').trim().toLowerCase();
}

function uniq(values: string[]): string[] {
  return Array.from(new Set(values.filter(Boolean)));
}

function scoreGrade(score: number): GoogleSchemaComplianceScore['grade'] {
  if (score >= 85) return 'excellent';
  if (score >= 70) return 'good';
  if (score >= 45) return 'fair';
  return 'poor';
}

function extractSchemaItems(result: GenericRecord): GenericRecord[] {
  const scrape = asRecord(result.scrape);
  const structuredData = scrape ? asRecord(scrape.structuredData) : null;
  const itemsRaw = Array.isArray(structuredData?.items)
    ? (structuredData.items as unknown[])
    : [];
  const jsonLdRaw = Array.isArray(structuredData?.jsonLd)
    ? (structuredData.jsonLd as unknown[])
    : [];

  const fromItems = itemsRaw
    .filter((item: unknown) => asRecord(item))
    .map((item: unknown) => item as GenericRecord);

  const fromJsonLd = jsonLdRaw
    .filter((item: unknown) => asRecord(item))
    .map((item: unknown) => item as GenericRecord);

  return [...fromItems, ...fromJsonLd];
}

function extractSchemaTypes(result: GenericRecord, items: GenericRecord[]): string[] {
  const schemaMarkup = asRecord(result.schema_markup);
  const markupTypes = Array.isArray(schemaMarkup?.schema_types)
    ? schemaMarkup?.schema_types.map(normalizeType)
    : [];

  const itemTypes: string[] = [];
  for (const item of items) {
    const directType = item['@type'] ?? item.type;
    if (Array.isArray(directType)) {
      for (const entry of directType) itemTypes.push(normalizeType(entry));
    } else {
      itemTypes.push(normalizeType(directType));
    }

    const graph = item['@graph'];
    if (Array.isArray(graph)) {
      for (const node of graph) {
        const n = asRecord(node);
        if (!n) continue;
        const nodeType = n['@type'] ?? n.type;
        if (Array.isArray(nodeType)) {
          for (const entry of nodeType) itemTypes.push(normalizeType(entry));
        } else {
          itemTypes.push(normalizeType(nodeType));
        }
      }
    }
  }

  return uniq([...markupTypes, ...itemTypes]);
}

function hasAnyType(types: string[], needles: string[]): boolean {
  return types.some((type) => needles.some((needle) => type.includes(needle)));
}

function detectSignals(result: GenericRecord): GoogleSchemaComplianceSignals {
  const schemaMarkup = asRecord(result.schema_markup);
  const items = extractSchemaItems(result);
  const schemaTypes = extractSchemaTypes(result, items);

  const jsonLdCountFromMarkup = Number(schemaMarkup?.json_ld_count || 0);
  const jsonLdCount = Number.isFinite(jsonLdCountFromMarkup)
    ? Math.max(jsonLdCountFromMarkup, items.length)
    : items.length;

  let hasAuthor = false;
  let hasDateModified = false;

  for (const item of items) {
    if (item.author || item.creator) hasAuthor = true;
    if (item.dateModified || item.datePublished) hasDateModified = true;
    const graph = item['@graph'];
    if (Array.isArray(graph)) {
      for (const node of graph) {
        const n = asRecord(node);
        if (!n) continue;
        if (n.author || n.creator) hasAuthor = true;
        if (n.dateModified || n.datePublished) hasDateModified = true;
      }
    }
  }

  return {
    jsonLdCount,
    schemaTypes,
    hasOrganization:
      toBool(schemaMarkup?.has_organization_schema) ||
      hasAnyType(schemaTypes, ['organization', 'localbusiness']),
    hasWebSite: hasAnyType(schemaTypes, ['website']),
    hasSearchAction: hasAnyType(schemaTypes, ['searchaction']),
    hasFaqPage:
      toBool(schemaMarkup?.has_faq_schema) || hasAnyType(schemaTypes, ['faqpage']),
    hasArticle: hasAnyType(schemaTypes, ['article', 'blogposting', 'newsarticle']),
    hasBreadcrumb: hasAnyType(schemaTypes, ['breadcrumblist']),
    hasProduct: hasAnyType(schemaTypes, ['product']),
    hasOffer: hasAnyType(schemaTypes, ['offer', 'aggregateoffer']),
    hasAuthor,
    hasDateModified,
  };
}

function computeScore(signals: GoogleSchemaComplianceSignals): { score: number; notes: string[] } {
  let score = 0;
  const notes: string[] = [];

  if (signals.jsonLdCount > 0) score += 20;
  if (signals.jsonLdCount >= 2) score += 6;
  if (signals.jsonLdCount >= 4) score += 4;

  const richTypeCount = [
    signals.hasOrganization,
    signals.hasWebSite,
    signals.hasArticle,
    signals.hasFaqPage,
    signals.hasBreadcrumb,
    signals.hasProduct,
  ].filter(Boolean).length;
  score += Math.min(18, richTypeCount * 3);

  if (signals.hasOrganization) score += 10;
  if (signals.hasWebSite) score += 8;
  if (signals.hasSearchAction) score += 8;
  if (signals.hasFaqPage) score += 8;
  if (signals.hasArticle) score += 6;
  if (signals.hasBreadcrumb) score += 4;
  if (signals.hasProduct && signals.hasOffer) score += 6;
  if (signals.hasAuthor) score += 4;
  if (signals.hasDateModified) score += 4;

  if (!signals.hasOrganization) {
    notes.push('Organization or LocalBusiness schema missing');
  }
  if (!signals.hasWebSite) {
    notes.push('WebSite schema missing');
  }
  if (!signals.hasSearchAction) {
    notes.push('WebSite SearchAction signal missing');
  }
  if (!signals.hasDateModified) {
    notes.push('dateModified/datePublished signal missing in schema');
  }

  return {
    score: Math.max(0, Math.min(100, Math.round(score))),
    notes,
  };
}

export function computeGoogleSchemaComplianceFromResult(
  result: GenericRecord,
): GoogleSchemaComplianceScore {
  const existing = asRecord(result.google_schema_compliance);
  if (existing && typeof existing.score === 'number' && Number.isFinite(existing.score)) {
    const existingScore = Math.max(0, Math.min(100, Math.round(Number(existing.score))));
    return {
      score: existingScore,
      grade: scoreGrade(existingScore),
      signals: detectSignals(result),
      notes: Array.isArray(existing.notes)
        ? existing.notes.map((item) => String(item)).slice(0, 20)
        : [],
      computed_at:
        typeof existing.computed_at === 'string'
          ? existing.computed_at
          : new Date().toISOString(),
    };
  }

  const signals = detectSignals(result);
  const { score, notes } = computeScore(signals);

  return {
    score,
    grade: scoreGrade(score),
    signals,
    notes,
    computed_at: new Date().toISOString(),
  };
}

export interface CorrelationSignals {
  contentLength: number;
  authority: number;
  crawlability: number;
}

export function extractCorrelationSignals(result: GenericRecord): CorrelationSignals {
  const content = asRecord(result.content_analysis);
  const domainIntelligence = asRecord(result.domain_intelligence);
  const ruleEngine = asRecord(result.rule_engine);
  const familyScores = asRecord(ruleEngine?.family_scores);

  const contentLengthRaw = Number(
    content?.word_count ??
      content?.wordCount ??
      asRecord(result.scrape)?.wordCount ??
      0,
  );
  const authorityRaw = Number(
    domainIntelligence?.authority_score ??
      result.authority_score ??
      0,
  );
  const crawlabilityRaw = Number(
    familyScores?.crawlability ??
      familyScores?.crawl ??
      0,
  );

  return {
    contentLength: Number.isFinite(contentLengthRaw) ? contentLengthRaw : 0,
    authority: Number.isFinite(authorityRaw) ? authorityRaw : 0,
    crawlability: Number.isFinite(crawlabilityRaw) ? crawlabilityRaw : 0,
  };
}
