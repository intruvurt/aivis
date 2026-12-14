import { GoogleGenAI, Type } from '@google/genai';

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });

export interface Entity {
  id: string;
  name: string;
  type: string;
  relevance: number;
}

export interface Relation {
  source: string;
  target: string;
  type: string;
}

export interface GraphData {
  nodes: Entity[];
  links: Relation[];
}

export interface VisibilityScores {
  citation: number;
  authority: number;
  uniqueness: number;
  readiness: number;
  coherence: number;
  overall: number;
}

export const geminiService = {
  async extractEntities(text: string): Promise<GraphData> {
    const response = await ai.models.generateContent({
      model: 'gemini-3-flash-preview',
      contents: `Extract key entities and their relationships from the following text. 
      Return a JSON object with 'nodes' (id, name, type, relevance [0-1]) and 'links' (source, target, type).
      Focus on technical concepts, people, metrics, and events.
      
      Text: ${text}`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            nodes: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  name: { type: Type.STRING },
                  type: { type: Type.STRING },
                  relevance: { type: Type.NUMBER },
                },
              },
            },
            links: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  source: { type: Type.STRING },
                  target: { type: Type.STRING },
                  type: { type: Type.STRING },
                },
              },
            },
          },
        },
      },
    });

    try {
      return JSON.parse(response.text || '{"nodes":[], "links":[]}');
    } catch (e) {
      console.error('Failed to parse graph data', e);
      return { nodes: [], links: [] };
    }
  },

  async simulateVisibility(graphJson: string): Promise<VisibilityScores> {
    const response = await ai.models.generateContent({
      model: 'gemini-3-flash-preview',
      contents: `Analyze this knowledge graph and predict its AI Visibility scores (0-100).
      Return JSON with 'citation', 'authority', 'uniqueness', 'readiness', 'coherence', and 'overall'.
      Also provide 3 actionable optimization tips.
      
      Graph: ${graphJson}`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            citation: { type: Type.NUMBER },
            authority: { type: Type.NUMBER },
            uniqueness: { type: Type.NUMBER },
            readiness: { type: Type.NUMBER },
            coherence: { type: Type.NUMBER },
            overall: { type: Type.NUMBER },
          },
        },
      },
    });

    try {
      return JSON.parse(
        response.text ||
          '{"citation":0, "authority":0, "uniqueness":0, "readiness":0, "coherence":0, "overall":0}'
      );
    } catch (e) {
      return { citation: 0, authority: 0, uniqueness: 0, readiness: 0, coherence: 0, overall: 0 };
    }
  },
};
