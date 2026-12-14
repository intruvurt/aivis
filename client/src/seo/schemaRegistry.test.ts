import { describe, expect, it } from 'vitest';
import {
  datasetSchema,
  landingSchema,
  methodologySchema,
  vocabularySchema,
} from './schemaRegistry.js';
import { ORGANIZATION_ID, SOFTWARE_APPLICATION_ID, WEBSITE_ID } from '../lib/seoSchema.js';

type JsonObject = Record<string, unknown>;

function graphNodes(graphDoc: JsonObject): JsonObject[] {
  const graph = graphDoc['@graph'];
  if (!Array.isArray(graph)) return [];
  return graph as JsonObject[];
}

function nodeByType(nodes: JsonObject[], type: string): JsonObject | undefined {
  return nodes.find((node) => {
    const rawType = node['@type'];
    if (Array.isArray(rawType)) {
      return rawType.map((entry) => String(entry)).includes(type);
    }
    return String(rawType || '') === type;
  });
}

describe('schema registry micro-graphs', () => {
  it('uses canonical organization and website ids in all graphs', () => {
    const docs = [
      landingSchema,
      methodologySchema,
      vocabularySchema,
      datasetSchema,
    ] as JsonObject[];

    for (const doc of docs) {
      const nodes = graphNodes(doc);
      const org = nodeByType(nodes, 'Organization');
      const website = nodeByType(nodes, 'WebSite');

      expect(org?.['@id']).toBe(ORGANIZATION_ID);
      expect(website?.['@id']).toBe(WEBSITE_ID);
    }
  });

  it('keeps landing product/app references attached to canonical ids', () => {
    const nodes = graphNodes(landingSchema as JsonObject);
    const app = nodeByType(nodes, 'SoftwareApplication');
    const product = nodeByType(nodes, 'Product');

    expect(app?.['@id']).toBe(SOFTWARE_APPLICATION_ID);
    expect((app?.creator as JsonObject | undefined)?.['@id']).toBe(ORGANIZATION_ID);
    expect((app?.publisher as JsonObject | undefined)?.['@id']).toBe(ORGANIZATION_ID);
    expect(String(product?.['@id'] || '')).toContain(SOFTWARE_APPLICATION_ID);
  });
});
