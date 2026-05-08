import axios from "axios";
import robotsParser from "robots-parser";
import xml2js from "xml2js";
import { buildEvidence } from "./evidence.js";

type AnyError = { message?: string; code?: string };

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Stage 2: Discovery - Fetch robots.txt and sitemap.xml
 */
export const performDiscovery = async (baseUrl: string) => {
  const evidence: unknown[] = [];
  const discoveryData: {
    robotsTxt: string | null;
    sitemap: string | null;
    urlCount: number;
    blockedPaths: string[];
    allowedPaths: string[];
  } = {
    robotsTxt: null,
    sitemap: null,
    urlCount: 0,
    blockedPaths: [],
    allowedPaths: []
  };

  try {
    // Fetch robots.txt
    const robotsUrl = `${baseUrl}/robots.txt`;
    try {
      const robotsResponse = await axios.get(robotsUrl, {
        timeout: 10000,
        validateStatus: (status) => status < 500
      });

      if (robotsResponse.status === 200 && robotsResponse.data) {
        discoveryData.robotsTxt = robotsResponse.data;
        const robots = (robotsParser as any)(robotsUrl, robotsResponse.data);
        
        evidence.push(buildEvidence({
          proof: `robots.txt found at ${robotsUrl}`,
          source: robotsUrl,
          verifiedBy: "HTTP Fetch",
          description: `robots.txt retrieved successfully (${robotsResponse.data.length} bytes)`
        }));

        // Parse sitemap references
        const sitemapMatches = robotsResponse.data.match(/Sitemap:\s*(.+)/gi);
        if (sitemapMatches && sitemapMatches.length > 0) {
          evidence.push(buildEvidence({
            proof: `Found ${sitemapMatches.length} sitemap reference(s) in robots.txt`,
            source: robotsUrl,
            verifiedBy: "Robots.txt Parser",
            description: sitemapMatches.join(", ")
          }));
        }
      } else {
        evidence.push(buildEvidence({
          proof: null,
          source: robotsUrl,
          description: `robots.txt not found (HTTP ${robotsResponse.status})`
        }));
      }
    } catch (error: unknown) {
      evidence.push(buildEvidence({
        proof: null,
        source: robotsUrl,
        description: `Failed to fetch robots.txt: ${errorMessage(error)}`
      }));
    }

    // Fetch sitemap documents (supports urlset and sitemapindex variants)
    const robotsSitemaps = typeof discoveryData.robotsTxt === "string"
      ? [...discoveryData.robotsTxt.matchAll(/Sitemap:\s*(.+)/gi)].map((m) => String(m[1] || "").trim())
      : [];
    const sitemapCandidates = [
      ...robotsSitemaps,
      `${baseUrl}/sitemap.xml`,
      `${baseUrl}/sitemap-index.xml`,
      `${baseUrl}/sitemap_index.xml`,
    ].filter(Boolean);

    const uniqueCandidates = [...new Set(sitemapCandidates)];
    const parser = new xml2js.Parser();
    let sitemapFound = false;

    for (const sitemapUrl of uniqueCandidates) {
      try {
        const sitemapResponse = await axios.get(sitemapUrl, {
          timeout: 10000,
          validateStatus: (status) => status < 500
        });

        if (sitemapResponse.status !== 200 || !sitemapResponse.data) {
          evidence.push(buildEvidence({
            proof: null,
            source: sitemapUrl,
            description: `sitemap not found (HTTP ${sitemapResponse.status})`
          }));
          continue;
        }

        const parsed = await parser.parseStringPromise(sitemapResponse.data);
        discoveryData.sitemap = sitemapResponse.data;
        sitemapFound = true;

        if (parsed.urlset && Array.isArray(parsed.urlset.url)) {
          discoveryData.urlCount = parsed.urlset.url.length;
          evidence.push(buildEvidence({
            proof: `Sitemap urlset found with ${discoveryData.urlCount} URLs`,
            source: sitemapUrl,
            verifiedBy: "XML Parser",
            description: `Parsed sitemap urlset (${discoveryData.urlCount} URL entries)`
          }));
          break;
        }

        if (parsed.sitemapindex && Array.isArray(parsed.sitemapindex.sitemap)) {
          const sitemapEntries = parsed.sitemapindex.sitemap;
          let nestedUrlCount = 0;

          for (const entry of sitemapEntries.slice(0, 8)) {
            const nestedLoc = Array.isArray(entry?.loc) ? String(entry.loc[0] || "").trim() : "";
            if (!nestedLoc) continue;
            try {
              const nestedResponse = await axios.get(nestedLoc, {
                timeout: 10000,
                validateStatus: (status) => status < 500
              });
              if (nestedResponse.status !== 200 || !nestedResponse.data) continue;
              const nestedParsed = await parser.parseStringPromise(nestedResponse.data);
              if (nestedParsed.urlset && Array.isArray(nestedParsed.urlset.url)) {
                nestedUrlCount += nestedParsed.urlset.url.length;
              }
            } catch {
              // Best effort: continue through remaining nested sitemaps.
            }
          }

          discoveryData.urlCount = nestedUrlCount;
          evidence.push(buildEvidence({
            proof: `Sitemap index found with ${sitemapEntries.length} sub-sitemaps`,
            source: sitemapUrl,
            verifiedBy: "XML Parser",
            description: `Resolved ${nestedUrlCount} URL entries across nested sitemap urlsets`
          }));
          break;
        }

        evidence.push(buildEvidence({
          proof: null,
          source: sitemapUrl,
          description: "Sitemap XML parsed but no urlset/sitemapindex entries were recognized"
        }));
      } catch (error: unknown) {
        evidence.push(buildEvidence({
          proof: null,
          source: sitemapUrl,
          description: `Failed to fetch sitemap: ${errorMessage(error)}`
        }));
      }
    }

    if (!sitemapFound) {
      evidence.push(buildEvidence({
        proof: null,
        source: `${baseUrl}/sitemap.xml`,
        description: "No sitemap document was reachable from standard or robots-declared paths"
      }));
    }

  } catch (error: unknown) {
    evidence.push(buildEvidence({
      proof: null,
      source: "Discovery Stage",
      description: `Discovery stage error: ${errorMessage(error)}`
    }));
  }

  return { evidence, discoveryData };
};

/**
 * Stage 3: Crawl - Fetch homepage and key pages
 */
export const performCrawl = async (url: string) => {
  const evidence: unknown[] = [];
  const crawlData: {
    statusCode: number | null;
    headers: Record<string, any>;
    redirectChain: Array<{ count: number; finalUrl: string }>;
    timingMetrics: Record<string, number>;
    content: any;
    error: string | null;
  } = {
    statusCode: null,
    headers: {},
    redirectChain: [],
    timingMetrics: {},
    content: null,
    error: null
  };

  const startTime = new Date().getTime();

  try {
    const response = await axios.get(url, {
      timeout: 15000,
      maxRedirects: 5,
      validateStatus: () => true, // Accept all status codes
      headers: {
        "User-Agent": "AI-VisibilityPro-Bot/1.0 (Forensic Web Analyzer)"
      }
    });

    const endTime = new Date().getTime();
    crawlData.timingMetrics.totalTime = endTime - startTime;
    crawlData.statusCode = response.status;
    crawlData.headers = response.headers;
    crawlData.content = response.data;

    evidence.push(buildEvidence({
      proof: `HTTP ${response.status} received in ${crawlData.timingMetrics.totalTime}ms`,
      source: url,
      verifiedBy: "HTTP Client",
      description: `Page fetched successfully with status ${response.status}`
    }));

    // Check for redirects
    if (response.request._redirectable && response.request._redirectable._redirectCount > 0) {
      crawlData.redirectChain.push({
        count: response.request._redirectable._redirectCount,
        finalUrl: response.request.res.responseUrl
      });
      
      evidence.push(buildEvidence({
        proof: `${response.request._redirectable._redirectCount} redirect(s) detected`,
        source: url,
        verifiedBy: "HTTP Client",
        description: `Final URL: ${response.request.res.responseUrl}`
      }));
    }

    // Record key headers
    const importantHeaders = ["content-type", "content-encoding", "cache-control", "x-robots-tag"];
    importantHeaders.forEach(header => {
      if (response.headers[header]) {
        evidence.push(buildEvidence({
          proof: `${header}: ${response.headers[header]}`,
          source: url,
          verifiedBy: "HTTP Headers",
          description: `Header ${header} present`
        }));
      }
    });

  } catch (error: unknown) {
    const err = (error ?? {}) as AnyError;
    crawlData.error = err.message || String(error);
    
    if (err.code === "ECONNABORTED") {
      evidence.push(buildEvidence({
        proof: null,
        source: url,
        description: "Request timeout after 15 seconds"
      }));
    } else if (err.code === "ENOTFOUND") {
      evidence.push(buildEvidence({
        proof: null,
        source: url,
        description: "Domain not found (DNS resolution failed)"
      }));
    } else {
      evidence.push(buildEvidence({
        proof: null,
        source: url,
        description: `Crawl failed: ${errorMessage(error)}`
      }));
    }
  }

  return { evidence, crawlData };
};
