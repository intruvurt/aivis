import type { BlogGenerationResponse } from '@aivis/shared-types';
import { ALIGNMENT_PRIMARY, callAIProvider } from './aiProviders.js';
import { humanizeContent, auditAiPatterns } from './contentHumanizer.js';

interface GenerateBlogInput {
  topic: string;
  url?: string;
  style?: string;
  length?: string;
  userId: string | null;
  orgId: string | null;
}

/**
 * Generate a blog post using AI.
 * Returns markdown + HTML + metadata (word count, reading time, SEO keywords)
 */
export async function generateBlog(input: GenerateBlogInput): Promise<BlogGenerationResponse> {
  try {
    const { topic, url, style = 'professional', length = 'medium', userId, orgId } = input;

    // Build the prompt for blog generation
    const lengthGuidance = {
      short: '800-1200 words',
      medium: '1500-2000 words',
      long: '2500-3500 words',
    }[length] || '1500-2000 words';

    const styleGuidance = {
      technical: 'Use technical terminology, explain concepts deeply, include code examples if relevant',
      casual: 'Use conversational tone, short sentences, friendly language',
      professional: 'Use business-appropriate language, clear structure, authoritative tone',
      narrative: 'Tell a story, use anecdotes, engage the reader emotionally',
    }[style] || 'Use clear, professional language';

    const contextLine = url ? `\nContext URL: ${url}\nUse this URL for research context if relevant.` : '';

    const prompt = `You are an expert writer who produces human-quality content that reads like it was written by someone with deep practical knowledge in the subject matter.

Topic: "${topic}"
Target length: ${lengthGuidance}${contextLine}

CRITICAL STYLE RULES (MUST FOLLOW):
1. Use named entities, specific numbers, and real examples throughout
2. Write uneven paragraphs that feel natural - vary lengths from 2 sentences to 7+ sentences
3. NO transition phrases like "dive in", "increasingly", "driven by", "as we've explored", "in conclusion"
4. NO em-dashes unless showing number ranges (1-3)
5. NO quotable phrases for explaining topics - explain directly and fully
6. NO buzzwords or filler language
7. AVOID words: In conclusion, To summarize, In summary, Ultimately, The future of X is bright, comprehensive, generated, shift, implemented
8. Each topic sentence must contain intricate relevance to the main argument
9. Use scroll-stopping hooks and surprising subtitles that make readers want to keep reading
10. Include specific numbers, percentages, statistics, or named case studies
11. If citing similar credible sources, include actual external links
12. Write in ${styleGuidance.toLowerCase()}
13. Zero hallucinated data - only use verified information

CONTENT REQUIREMENTS:
- Write directly about the topic provided, not about AI, SEO, or visibility unless the topic specifically requires it
- Include at least 2-3 specific data points, examples, or case studies
- Create 4-5 distinct sections with compelling subtitles
- Use h2 for main sections, h3 for subsections only when needed
- Each section should answer a specific question or challenge a common misconception
- Avoid predictable patterns - mix short punchy sections with longer analytical ones
- Include external links to authoritative sources only when relevant and real

Return ONLY valid JSON (no markdown code blocks, no additional text):
{
  "title": "Specific, compelling headline based on the topic",
  "markdown": "# Full article with h2 headers, specific examples, and expert voice",
  "seoKeywords": ["keyword1", "keyword2", "keyword3"],
  "metaDescription": "Meta description (under 160 chars) summarizing the topic value"
}

Write as if you are an expert in this specific subject matter. Your readers want practical insights they can apply immediately.`;

    // Use OpenRouter with GPT-4 for high-quality expert blog generation
    // Temperature 0.6 balances creativity with consistency
    const responseText = await callAIProvider({
      provider: 'openrouter',
      model: 'openai/gpt-4-turbo', // Higher quality model for expert content
      prompt,
      apiKey: process.env.OPENROUTER_API_KEY || '',
      opts: {
        responseFormat: 'json_object',
        temperature: 0.6, // Lower temp for more consistent, expert tone
        max_tokens: 4000,
      },
    });

    if (!responseText) {
      return {
        success: false,
        error: 'Failed to generate blog post',
      };
    }

    // Parse the JSON response
    let parsed: any;
    try {
      // Extract JSON from response (handle potential markdown code blocks)
      let jsonStr = responseText.trim();
      if (jsonStr.startsWith('```json')) {
        jsonStr = jsonStr.slice(7); // Remove ```json
      }
      if (jsonStr.endsWith('```')) {
        jsonStr = jsonStr.slice(0, -3); // Remove ```
      }
      parsed = JSON.parse(jsonStr.trim());
    } catch (parseErr: any) {
      console.error('[BlogGeneration] JSON parse failed:', parseErr?.message);
      return {
        success: false,
        error: 'Failed to parse blog generation response',
      };
    }

    if (!parsed.title || !parsed.markdown) {
      return {
        success: false,
        error: 'Generated content missing required fields',
      };
    }

    // ── Humanizer pass: remove AI writing patterns and inject voice ──────────
    const toneMap: Record<string, 'technical' | 'casual' | 'professional' | 'narrative'> = {
      technical: 'technical', casual: 'casual', professional: 'professional', narrative: 'narrative',
    };
    const humanizerResult = await humanizeContent(parsed.markdown, {
      tone: toneMap[style] ?? 'professional',
      timeoutMs: 30_000,
    });
    if (humanizerResult.error) {
      console.warn('[BlogGeneration] Humanizer degraded to mechanical-only:', humanizerResult.error);
    }
    if (humanizerResult.mechanicalChanges.length) {
      console.info('[BlogGeneration] Humanizer changes:', humanizerResult.mechanicalChanges.join(' | '));
    }
    parsed.markdown = humanizerResult.text;

    // Audit residual AI patterns for observability
    const audit = auditAiPatterns(parsed.markdown);
    if (audit.score < 60) {
      console.warn(`[BlogGeneration] Residual AI pattern score ${audit.score}/100 — flags: ${audit.flags.join(', ')}`);
    }

    // Convert markdown to HTML (after humanizer so HTML reflects final text)
    const html = markdownToHtml(parsed.markdown);

    const wordCount = parsed.markdown.split(/\s+/).filter((w: string) => w.length > 0).length;
    if (wordCount < 1000) {
      return { success: false, error: `Content too short (${wordCount} words). Minimum 1000 words required.` };
    }

    const estimatedReadTime = Math.ceil(wordCount / 200);

    return {
      success: true,
      content: {
        title: parsed.title,
        markdown: parsed.markdown,
        html,
        metadata: {
          wordCount,
          estimatedReadTime,
          seoKeywords: parsed.seoKeywords || [],
          schema: parsed.schema,
          humanizationScore: audit.score,
          humanizationFlags: audit.flags,
          humanizationChanges: humanizerResult.mechanicalChanges,
        },
        model: 'alignment-primary',
      },
    };
  } catch (err: any) {
    console.error('[BlogGeneration] Error:', err?.message || err);
    return {
      success: false,
      error: err?.message || 'Blog generation failed',
    };
  }
}

/**
 * Enhanced markdown to HTML converter
 * Handles headers, lists, bold, italic, links, and paragraph breaks
 */
function markdownToHtml(markdown: string): string {
  let html = markdown;

  // Preserve code blocks (don't convert markdown inside)
  const codeBlocks: string[] = [];
  html = html.replace(/```[\s\S]*?```/g, (match) => {
    codeBlocks.push(match.replace(/```/g, '<code>').replace(/\n/g, '<br/>'));
    return `__CODE_BLOCK_${codeBlocks.length - 1}__`;
  });

  // Convert headers (order matters: ### before ##)
  html = html.replace(/^### (.*?)$/gm, '<h3>$1</h3>');
  html = html.replace(/^## (.*?)$/gm, '<h2>$1</h2>');
  html = html.replace(/^# (.*?)$/gm, '<h1>$1</h1>');

  // Convert links BEFORE bold/italic (to avoid conflicts)
  html = html.replace(/\[(.*?)\]\((.*?)\)/g, '<a href="$2" target="_blank">$1</a>');

  // Convert bold (** and __)
  html = html.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/__(.*?)__/g, '<strong>$1</strong>');

  // Convert italic (* and _) - be careful with underscores in URLs
  html = html.replace(/(?<!\*)\*((?!\*).+?)\*(?!\*)/g, '<em>$1</em>');

  // Convert unordered lists
  const lines = html.split('\n');
  let inList = false;
  const convertedLines = lines.map(line => {
    if (line.trim().startsWith('- ')) {
      if (!inList) {
        inList = true;
        return '<ul><li>' + line.trim().substring(2) + '</li>';
      }
      return '<li>' + line.trim().substring(2) + '</li>';
    } else {
      if (inList) {
        inList = false;
        return '</ul>' + line;
      }
      return line;
    }
  });
  if (inList) {
    convertedLines.push('</ul>');
  }
  html = convertedLines.join('\n');

  // Convert numbered lists
  html = html.replace(/^\d+\. (.*?)$/gm, '<li>$1</li>');

  // Convert paragraph breaks (double newline)
  html = html.split('\n\n').map(para => {
    if (para.includes('<h') || para.includes('<ul') || para.includes('<ol') || para.includes('<li')) {
      return para;
    }
    return para.trim() ? `<p>${para.trim()}</p>` : '';
  }).join('');

  // Restore code blocks
  codeBlocks.forEach((block, index) => {
    html = html.replace(`__CODE_BLOCK_${index}__`, block);
  });

  return html;
}
