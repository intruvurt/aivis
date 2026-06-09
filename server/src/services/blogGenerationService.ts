import type { BlogGenerationResponse } from '../../../shared/types.js';
import { ALIGNMENT_PRIMARY, callAIProvider } from './aiProviders.js';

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

    const prompt = `Generate a blog post with the following requirements:

Topic: "${topic}"
Target length: ${lengthGuidance}
Tone: ${styleGuidance}${contextLine}

Return ONLY valid JSON (no markdown code blocks, no additional text) with this exact structure:
{
  "title": "Blog post title here",
  "markdown": "# Full blog post in markdown format...",
  "seoKeywords": ["keyword1", "keyword2", "keyword3"],
  "metaDescription": "Short meta description for SEO"
}

Requirements:
- Title should be compelling and SEO-friendly
- Markdown should be well-formatted with proper headers, lists, and paragraphs
- Include h2 and h3 headers for structure
- Add at least 3 relevant internal links with [text](url) format
- Ensure content is original and valuable
- Word count should match the target length approximately
- SEO keywords should be naturally incorporated throughout`;

    // Call the primary AI model for blog generation
    const responseText = await callAIProvider({
      providerInput: ALIGNMENT_PRIMARY,
      prompt,
      apiKey: process.env.OPENROUTER_API_KEY || '',
      opts: {
        responseFormat: 'json_object',
        temperature: 0.7,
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

    // Convert markdown to HTML (simple conversion, in production use a library like marked)
    const html = markdownToHtml(parsed.markdown);

    // Calculate metadata
    const wordCount = parsed.markdown.split(/\s+/).length;
    const estimatedReadTime = Math.ceil(wordCount / 200); // Assume 200 words per minute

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
 * Simple markdown to HTML converter
 * In production, use a library like 'marked'
 */
function markdownToHtml(markdown: string): string {
  let html = markdown;

  // Convert headers
  html = html.replace(/^### (.*?)$/gm, '<h3>$1</h3>');
  html = html.replace(/^## (.*?)$/gm, '<h2>$1</h2>');
  html = html.replace(/^# (.*?)$/gm, '<h1>$1</h1>');

  // Convert bold
  html = html.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/__(.*?)__/g, '<strong>$1</strong>');

  // Convert italic
  html = html.replace(/\*(.*?)\*/g, '<em>$1</em>');
  html = html.replace(/_(.*?)_/g, '<em>$1</em>');

  // Convert links
  html = html.replace(/\[(.*?)\]\((.*?)\)/g, '<a href="$2">$1</a>');

  // Convert lists
  html = html.replace(/^\- (.*?)$/gm, '<li>$1</li>');
  html = html.replace(/(<li>.*?<\/li>)/s, (match) => {
    return '<ul>' + match + '</ul>';
  });

  // Convert line breaks
  html = html.replace(/\n\n/g, '</p><p>');
  html = '<p>' + html + '</p>';

  return html;
}
