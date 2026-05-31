import { buildEvidence } from "./evidence.js";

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
  return [];
};

/**
 * Stage 6: Content Clarity - Assess content structure and clarity
 */
export const analyzeContentClarity = (extractedData: any, url: string) => {
  const evidence: ReturnType<typeof buildEvidence>[] = [];
  const headingValues = Object.values(extractedData.headings || {}) as string[][];
  const flattenedHeadings = headingValues.flat().filter((heading): heading is string => typeof heading === 'string');
  const contentData = {
    wordCount: extractedData.wordCount,
    headingStructure: { h1Count: 0, h2Count: 0, h3Count: 0, totalHeadings: 0 },
    thinContent: false,
    hasAbout: false,
    hasPricing: false,
    hasContact: false,
    hasFAQ: false,
    sentenceCount: 0,
    avgWordsPerSentence: 0,
    directAnswerDensity: 0,
    entitySignals: [] as string[]
  };

  try {
    // Analyze heading structure
    contentData.headingStructure.h1Count = extractedData.headings.h1.length;
    contentData.headingStructure.h2Count = extractedData.headings.h2.length;
    contentData.headingStructure.h3Count = extractedData.headings.h3.length;
    contentData.headingStructure.totalHeadings = headingValues.reduce((sum, arr) => sum + arr.length, 0);

    if (contentData.headingStructure.totalHeadings > 0) {
      evidence.push(buildEvidence({
        proof: `Heading structure: ${contentData.headingStructure.h1Count} H1, ${contentData.headingStructure.h2Count} H2, ${contentData.headingStructure.h3Count} H3`,
        source: url,
        verifiedBy: "Content Analyzer",
        description: "Page has structured heading hierarchy"
      }));
    } else {
      evidence.push(buildEvidence({
        proof: null,
        source: url,
        description: "No heading structure found"
      }));
    }

    const bodyText = typeof extractedData.bodyText === "string" ? extractedData.bodyText : "";
    const sentences = bodyText.split(/[.!?]+/).map((sentence: string) => sentence.trim()).filter(Boolean);
    contentData.sentenceCount = sentences.length;
    contentData.avgWordsPerSentence = extractedData.wordCount / Math.max(contentData.sentenceCount, 1);
    contentData.directAnswerDensity = sentences.filter((sentence: string) =>
      /\b(is|are|helps|provides|offers|enables|supports|includes|means)\b/i.test(sentence) && sentence.split(/\s+/).filter(Boolean).length <= 28
    ).length;

    evidence.push(buildEvidence({
      proof: `${contentData.sentenceCount} sentences; average ${contentData.avgWordsPerSentence.toFixed(1)} words per sentence; ${contentData.directAnswerDensity} answer-first statements`,
      source: url,
      verifiedBy: "Content Analyzer",
      description: "Readability and answer-first extractability measured with deterministic rules"
    }));

    // Check for thin content
    if (extractedData.wordCount < 300) {
      contentData.thinContent = true;
      evidence.push(buildEvidence({
        proof: `Low word count: ${extractedData.wordCount} words`,
        source: url,
        verifiedBy: "Content Analyzer",
        description: "Page may have thin content (< 300 words)"
      }));
    } else {
      evidence.push(buildEvidence({
        proof: `Adequate word count: ${extractedData.wordCount} words`,
        source: url,
        verifiedBy: "Content Analyzer",
        description: "Page has substantial content"
      }));
    }

    // Check for About section
    const aboutKeywords = /about|who we are|our story|our mission/i;
    const hasAboutInHeadings = flattenedHeadings.some((heading) => aboutKeywords.test(heading));
    const hasAboutInText = aboutKeywords.test(bodyText);
    
    if (hasAboutInHeadings || hasAboutInText) {
      contentData.hasAbout = true;
      evidence.push(buildEvidence({
        proof: "About/company information section detected",
        source: url,
        verifiedBy: "Content Analyzer",
        description: "Page contains about/company information"
      }));
    } else {
      evidence.push(buildEvidence({
        proof: null,
        source: url,
        description: "No about/company information section detected"
      }));
    }

    // Check for Pricing section
    const pricingKeywords = /pricing|plans|cost|price|subscription|buy now|purchase/i;
    const hasPricingInHeadings = flattenedHeadings.some((heading) => pricingKeywords.test(heading));
    const hasPricingInText = pricingKeywords.test(bodyText);
    
    if (hasPricingInHeadings || hasPricingInText) {
      contentData.hasPricing = true;
      evidence.push(buildEvidence({
        proof: "Pricing information detected",
        source: url,
        verifiedBy: "Content Analyzer",
        description: "Page contains pricing/cost information"
      }));
    } else {
      evidence.push(buildEvidence({
        proof: null,
        source: url,
        description: "No pricing information detected"
      }));
    }

    // Check for FAQ section
    const faqKeywords = /faq|frequently asked questions|questions and answers/i;
    const hasFAQInHeadings = flattenedHeadings.some((heading) => faqKeywords.test(heading));
    const hasFAQInText = faqKeywords.test(bodyText);

    if (hasFAQInHeadings || hasFAQInText) {
      contentData.hasFAQ = true;
      evidence.push(buildEvidence({
        proof: "FAQ or question-answer section detected",
        source: url,
        verifiedBy: "Content Analyzer",
        description: "Page contains deterministic FAQ coverage signal"
      }));
    } else {
      evidence.push(buildEvidence({
        proof: null,
        source: url,
        description: "No FAQ coverage signal detected"
      }));
    }

    // Check for Contact section
    const contactKeywords = /contact|email|phone|address|get in touch|reach us|support/i;
    const hasContactInHeadings = flattenedHeadings.some((heading) => contactKeywords.test(heading));
    const hasContactInText = contactKeywords.test(bodyText);
    const hasContactInMeta = extractedData.metaTags["contact"] || extractedData.metaTags["email"];
    
    if (hasContactInHeadings || hasContactInText || hasContactInMeta) {
      contentData.hasContact = true;
      evidence.push(buildEvidence({
        proof: "Contact information detected",
        source: url,
        verifiedBy: "Content Analyzer",
        description: "Page contains contact information"
      }));
    } else {
      evidence.push(buildEvidence({
        proof: null,
        source: url,
        description: "No contact information detected"
      }));
    }

    // Extract entity signals from JSON-LD
    const schemaRecords = flattenJsonLd(extractedData.jsonLd);
    if (schemaRecords.length > 0) {
      schemaRecords.forEach((ld) => {
        contentData.entitySignals.push(...schemaTypeNames(ld));
        if (typeof ld.name === "string" && ld.name.trim().length > 0) {
          contentData.entitySignals.push(`Name: ${ld.name.trim()}`);
        }
        if (typeof ld.description === "string" && ld.description.trim().length > 0) {
          contentData.entitySignals.push("Description present");
        }
      });
      
      evidence.push(buildEvidence({
        proof: `Entity signals from structured data: ${contentData.entitySignals.join(", ")}`,
        source: url,
        verifiedBy: "Schema Parser",
        description: "Entity information found in structured data"
      }));
    }

  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    evidence.push(buildEvidence({
      proof: null,
      source: url,
      description: `Content analysis error: ${message}`
    }));
  }

  return { evidence, contentData };
};
