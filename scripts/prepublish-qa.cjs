#!/usr/bin/env node
/**
 * AiVIS Cite Ledger Prepublish QA Gate
 *
 * Validates a content file against the canonical response template rules.
 * ALL gates must pass. Any failure exits with code 1 and blocks publish.
 *
 * Usage:
 *   node scripts/prepublish-qa.js --file content/pillar/my-page.md
 *   node scripts/prepublish-qa.js --dir content/sub-pages
 *   node scripts/prepublish-qa.js --all
 */

// @ts-check
"use strict";

const fs = require("fs");
const path = require("path");

// ── Constants ─────────────────────────────────────────────────────────────────

const REQUIRED_SECTIONS_IN_ORDER = [
  "DIRECT_ANSWER",
  "STEPS",
  "DECISION_TABLE",
  "EVIDENCE",
  "CONSTRAINTS",
];

const BANNED_HEADER_PATTERNS = [
  /\bintroduction\b/i,
  /\boverview\b/i,
  /\bsummary\b/i,
  /\bultimate guide\b/i,
  /\beverything you need to know\b/i,
  /\bleverage\b/i,
  /\bharness\b/i,
  /\bunlock\b/i,
  /\bempower\b/i,
  /\bbest\b.{0,20}\bever\b/i,
];

const BANNED_DIRECT_ANSWER_PATTERNS = [
  /\bamazing\b/i,
  /\bworld-class\b/i,
  /\bpowerful solution\b/i,
  /\brobust\b/i,
  /\bseamless\b/i,
  /\binnovative\b/i,
  /\bcutting.edge\b/i,
  /\bgame.changer\b/i,
];

const BANNED_CTA_PATTERNS = [
  /try .{0,20} today!/i,
  /sign up now/i,
  /get started/i,
  /\bclick here\b/i,
  /\blearn more\b/i,
];

const CITATION_PLACEHOLDER = /\[CITATION REQUIRED\]/;

const BANNED_CROSS_REFERENCE_PATTERNS = [
  /as mentioned above/i,
  /as covered above/i,
  /as noted earlier/i,
  /see the section above/i,
  /previously discussed/i,
  /as we saw/i,
  /as discussed above/i,
  /refer to the .{0,30} section above/i,
];

const BANNED_NARRATIVE_FRAMING_PATTERNS = [
  /we built .{0,40} because/i,
  /was created .{0,20} because/i,
  /how .{0,30} came to be/i,
  /the story behind/i,
  /origin story/i,
  /we created .{0,40} because/i,
];

// ── Parsers ───────────────────────────────────────────────────────────────────

function readContent(filePath) {
  if (!fs.existsSync(filePath)) throw new Error(`File not found: ${filePath}`);
  return fs.readFileSync(filePath, "utf-8");
}

function extractFrontmatter(content) {
  const match = content.match(/^---\n([\s\S]*?)\n---/);
  if (!match) return {};
  const fm = {};
  for (const line of match[1].split("\n")) {
    const colonIdx = line.indexOf(":");
    if (colonIdx === -1) continue;
    const key = line.slice(0, colonIdx).trim();
    const val = line
      .slice(colonIdx + 1)
      .trim()
      .replace(/^["']|["']$/g, "");
    if (key) fm[key] = val;
  }
  return fm;
}

function stripFrontmatter(content) {
  return content.replace(/^---\n[\s\S]*?\n---\n/, "");
}

function extractHeaders(content) {
  return (content.match(/^#{1,6} .+$/gm) || []).map((h) =>
    h.replace(/^#{1,6} /, ""),
  );
}

function extractSectionContent(content, sectionMarker) {
  const markerIndex = content.indexOf(`[${sectionMarker}]`);
  if (markerIndex === -1) return null;
  const otherMarkers = REQUIRED_SECTIONS_IN_ORDER.filter(
    (s) => s !== sectionMarker,
  );
  let endIndex = content.length;
  for (const next of otherMarkers) {
    const idx = content.indexOf(`[${next}]`, markerIndex + 1);
    if (idx !== -1 && idx < endIndex) endIndex = idx;
  }
  // Stop at the next H2 heading that follows the section's own header line
  const ownHeadingEnd = content.indexOf("\n", markerIndex);
  const nextH2 = content.indexOf("\n## ", ownHeadingEnd + 1);
  if (nextH2 !== -1 && nextH2 < endIndex) endIndex = nextH2;
  return content.slice(markerIndex, endIndex);
}

function countExternalCitations(content) {
  const citationPattern =
    /^(?!\s*<!--).+·.+·.+(?:https?:\/\/\S+|URL withheld)/gm;
  const all = content.match(citationPattern) || [];
  return all.filter((line) => !CITATION_PLACEHOLDER.test(line)).length;
}

function getRequiredCitations(fm) {
  const raw = parseInt(fm["external_citations_required"] || "2", 10);
  return Number.isFinite(raw) ? raw : 2;
}

// ── Gate Validators ───────────────────────────────────────────────────────────

function gateSectionOrderCorrect(body) {
  const positions = REQUIRED_SECTIONS_IN_ORDER.map((s) => ({
    section: s,
    index: body.indexOf(`[${s}]`),
  }));
  const missing = positions.filter((p) => p.index === -1);
  if (missing.length > 0) {
    return {
      gate: "section_order_correct",
      passed: false,
      message: `Missing required sections: ${missing.map((m) => m.section).join(", ")}`,
    };
  }
  for (let i = 1; i < positions.length; i++) {
    if (positions[i].index < positions[i - 1].index) {
      return {
        gate: "section_order_correct",
        passed: false,
        message: `[${positions[i].section}] appears before [${positions[i - 1].section}] — order must be DIRECT_ANSWER → STEPS → DECISION_TABLE → EVIDENCE`,
      };
    }
  }
  return {
    gate: "section_order_correct",
    passed: true,
    message: "All 4 sections present in correct order",
  };
}

function gateDirectAnswerPresent(body) {
  const section = extractSectionContent(body, "DIRECT_ANSWER");
  if (!section)
    return {
      gate: "direct_answer_present",
      passed: false,
      message: "[DIRECT_ANSWER] section not found",
    };
  const textLines = section
    .split("\n")
    .filter(
      (l) =>
        l.trim() &&
        !l.trim().startsWith("#") &&
        !l.trim().startsWith("<!--") &&
        !l.trim().startsWith("-->"),
    )
    .join(" ");
  const sentences = textLines.match(/[^.!?]+[.!?]+/g) || [];
  if (sentences.length > 6) {
    return {
      gate: "direct_answer_present",
      passed: false,
      message: `DIRECT_ANSWER exceeds sentence limit (~${sentences.length} detected). Reduce to ≤ 3 sentences.`,
    };
  }
  return {
    gate: "direct_answer_present",
    passed: true,
    message: `DIRECT_ANSWER present (~${sentences.length} sentences)`,
  };
}

function gateNoMarketingLanguage(body) {
  const section = extractSectionContent(body, "DIRECT_ANSWER");
  if (!section)
    return {
      gate: "no_marketing_language",
      passed: true,
      message: "DIRECT_ANSWER absent — skipped",
    };
  for (const pattern of BANNED_DIRECT_ANSWER_PATTERNS) {
    if (pattern.test(section)) {
      return {
        gate: "no_marketing_language",
        passed: false,
        message: `Marketing language in DIRECT_ANSWER: matches /${pattern.source}/`,
      };
    }
  }
  return {
    gate: "no_marketing_language",
    passed: true,
    message: "No marketing language in DIRECT_ANSWER",
  };
}

function gateStepsPresent(body) {
  const section = extractSectionContent(body, "STEPS");
  if (!section)
    return {
      gate: "steps_present",
      passed: false,
      message: "[STEPS] section not found",
    };
  const numberedItems = section.match(/^\d+\.\s+/gm) || [];
  if (numberedItems.length < 3) {
    return {
      gate: "steps_present",
      passed: false,
      message: `STEPS has ${numberedItems.length} numbered items — minimum is 3`,
    };
  }
  if (numberedItems.length > 7) {
    return {
      gate: "steps_present",
      passed: false,
      message: `STEPS has ${numberedItems.length} numbered items — maximum is 7`,
    };
  }
  return {
    gate: "steps_present",
    passed: true,
    message: `STEPS present with ${numberedItems.length} numbered items`,
  };
}

function gateDecisionTablePresent(body) {
  const section = extractSectionContent(body, "DECISION_TABLE");
  if (!section)
    return {
      gate: "decision_table_present",
      passed: false,
      message: "[DECISION_TABLE] section not found",
    };
  const tableRows = section.match(/^\|[^|]+\|/gm) || [];
  const dataRows = tableRows.filter((r) => !r.match(/^\|[\s\-|]+\|$/));
  if (dataRows.length < 4) {
    return {
      gate: "decision_table_present",
      passed: false,
      message: `DECISION_TABLE has ${Math.max(0, dataRows.length - 1)} data rows — minimum is 3`,
    };
  }
  return {
    gate: "decision_table_present",
    passed: true,
    message: `DECISION_TABLE present with ${dataRows.length - 1} data rows`,
  };
}

function gateEvidencePresent(body) {
  const section = extractSectionContent(body, "EVIDENCE");
  if (!section)
    return {
      gate: "evidence_present",
      passed: false,
      message: "[EVIDENCE] section not found",
    };
  return {
    gate: "evidence_present",
    passed: true,
    message: "EVIDENCE section present",
  };
}

function gateExternalCitationsMinimum(body, required) {
  const count = countExternalCitations(body);
  if (count < required) {
    return {
      gate: "external_citations_minimum",
      passed: false,
      message: `Found ${count} valid citation(s) — required: ${required}. Replace [CITATION REQUIRED] placeholders with real citations (Source · Author · Date · URL).`,
    };
  }
  return {
    gate: "external_citations_minimum",
    passed: true,
    message: `${count}/${required} external citations present`,
  };
}

function gateCitationFormatValid(body) {
  const section = extractSectionContent(body, "EVIDENCE");
  if (!section)
    return {
      gate: "citation_format_valid",
      passed: true,
      message: "EVIDENCE absent — skipped",
    };
  const potentialCitations = section.match(/^\d+\.\s+.{20,}$/gm) || [];
  const malformed = potentialCitations.filter(
    (line) =>
      !CITATION_PLACEHOLDER.test(line) &&
      !line.includes("·") &&
      !line.includes("[CITATION") &&
      line.length > 30,
  );
  if (malformed.length > 0) {
    return {
      gate: "citation_format_valid",
      passed: false,
      message: `${malformed.length} citation(s) appear malformed (missing · separators). Format: Source · Author · Date · URL`,
    };
  }
  return {
    gate: "citation_format_valid",
    passed: true,
    message: "Citation format valid",
  };
}

function gateNoBannedHeaders(content) {
  const headers = extractHeaders(content);
  for (const header of headers) {
    for (const pattern of BANNED_HEADER_PATTERNS) {
      if (pattern.test(header)) {
        return {
          gate: "no_banned_headers",
          passed: false,
          message: `Banned header: "${header}" matches /${pattern.source}/. Rewrite as a real user question.`,
        };
      }
    }
  }
  return {
    gate: "no_banned_headers",
    passed: true,
    message: `${headers.length} headers checked — clean`,
  };
}

function gateConstraintsPresent(body) {
  const section = extractSectionContent(body, "CONSTRAINTS");
  if (!section) {
    return {
      gate: "constraints_present",
      passed: false,
      message:
        "[CONSTRAINTS] section not found — add correctness conditions, edge cases, and failure modes",
    };
  }
  const bullets = section.match(/^[-*]\s+/gm) || [];
  if (bullets.length < 3) {
    return {
      gate: "constraints_present",
      passed: false,
      message: `CONSTRAINTS has ${bullets.length} bullet(s) — minimum is 3 (correctness conditions, edge cases, failure modes)`,
    };
  }
  return {
    gate: "constraints_present",
    passed: true,
    message: `CONSTRAINTS present with ${bullets.length} bullet points`,
  };
}

function gateNoCrossReferenceLanguage(body) {
  for (const pattern of BANNED_CROSS_REFERENCE_PATTERNS) {
    if (pattern.test(body)) {
      return {
        gate: "no_cross_reference_language",
        passed: false,
        message: `Cross-reference language detected: matches /${pattern.source}/. Each section must be standalone — no references to prior sections.`,
      };
    }
  }
  return {
    gate: "no_cross_reference_language",
    passed: true,
    message: "No cross-reference language detected",
  };
}

function gateNoNarrativeFraming(body) {
  for (const pattern of BANNED_NARRATIVE_FRAMING_PATTERNS) {
    if (pattern.test(body)) {
      return {
        gate: "no_narrative_framing",
        passed: false,
        message: `Narrative/origin framing detected: matches /${pattern.source}/. Use functional naming only — no origin stories.`,
      };
    }
  }
  return {
    gate: "no_narrative_framing",
    passed: true,
    message: "No narrative framing detected",
  };
}

function gateCtaOutcomeLinked(body) {
  for (const pattern of BANNED_CTA_PATTERNS) {
    if (pattern.test(body)) {
      return {
        gate: "cta_outcome_linked",
        passed: false,
        message: `Banned CTA pattern: matches /${pattern.source}/. CTAs must name a specific result.`,
      };
    }
  }
  return {
    gate: "cta_outcome_linked",
    passed: true,
    message: "No banned CTA patterns detected",
  };
}

// ── Runner ────────────────────────────────────────────────────────────────────

function validateFile(filePath) {
  const raw = readContent(filePath);
  const fm = extractFrontmatter(raw);
  const body = stripFrontmatter(raw);
  const requiredCitations = getRequiredCitations(fm);

  const gates = [
    gateSectionOrderCorrect(body),
    gateDirectAnswerPresent(body),
    gateNoMarketingLanguage(body),
    gateStepsPresent(body),
    gateDecisionTablePresent(body),
    gateEvidencePresent(body),
    gateConstraintsPresent(body),
    gateExternalCitationsMinimum(body, requiredCitations),
    gateCitationFormatValid(body),
    gateNoBannedHeaders(body),
    gateCtaOutcomeLinked(body),
    gateNoCrossReferenceLanguage(body),
    gateNoNarrativeFraming(body),
  ];

  return {
    file: filePath,
    passed: gates.every((g) => g.passed),
    gates,
    citationCount: countExternalCitations(body),
    citationsRequired: requiredCitations,
  };
}

function collectFiles(target) {
  const stat = fs.statSync(target);
  if (stat.isFile()) return [target];
  if (stat.isDirectory()) {
    return fs
      .readdirSync(target)
      .filter((f) => f.endsWith(".md"))
      .map((f) => path.join(target, f));
  }
  return [];
}

function printReport(report) {
  const status = report.passed ? "\u2705 PASS" : "\u274C BLOCKED";
  console.log(`\n${status} — ${path.relative(process.cwd(), report.file)}`);
  console.log(
    `   Citations: ${report.citationCount}/${report.citationsRequired} required`,
  );
  for (const gate of report.gates) {
    const icon = gate.passed ? "  \u2713" : "  \u2717";
    const label = gate.passed ? gate.gate : `FAIL: ${gate.gate}`;
    console.log(`${icon} [${label}] ${gate.message}`);
  }
}

function main() {
  const args = process.argv.slice(2);
  let files = [];

  const fileArg = args.indexOf("--file");
  const dirArg = args.indexOf("--dir");
  const allArg = args.includes("--all");

  if (fileArg !== -1 && args[fileArg + 1]) {
    files = [args[fileArg + 1]];
  } else if (dirArg !== -1 && args[dirArg + 1]) {
    files = collectFiles(args[dirArg + 1]);
  } else if (allArg) {
    const contentRoot = path.join(process.cwd(), "content");
    files = [
      ...collectFiles(path.join(contentRoot, "pillar")),
      ...collectFiles(path.join(contentRoot, "sub-pages")),
    ].filter((f) => !f.endsWith("sub-page-queue.md"));
  } else {
    console.error(
      "Usage: node scripts/prepublish-qa.js --file <path> | --dir <path> | --all",
    );
    process.exit(1);
  }

  if (files.length === 0) {
    console.error("No .md files found at the specified path.");
    process.exit(1);
  }

  console.log(
    `\nAiVIS Cite Ledger Prepublish QA Gate — checking ${files.length} file(s)\n${"\u2500".repeat(60)}`,
  );

  const reports = files.map(validateFile);
  reports.forEach(printReport);

  const passed = reports.filter((r) => r.passed).length;
  const blocked = reports.length - passed;

  console.log(`\n${"\u2500".repeat(60)}`);
  console.log(`Result: ${passed} passed, ${blocked} BLOCKED`);

  if (blocked > 0) {
    console.log(
      "\n\uD83D\uDEAB PUBLISH BLOCKED — resolve all \u2717 gates above before releasing.\n",
    );
    process.exit(1);
  }

  console.log("\n\u2705 All gates passed — cleared for publish.\n");
  process.exit(0);
}

main();

