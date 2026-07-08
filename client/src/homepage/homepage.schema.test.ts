import { describe, expect, it } from 'vitest';
import { generateHomepageStructuredData } from './homepage.schema.js';
import {
  BASE_URL,
  ORGANIZATION_ID,
  SOFTWARE_APPLICATION_ID,
  WEBSITE_ID,
} from '../lib/seoSchema.js';

type JsonObject = Record<string, unknown>;

function findByType(items: JsonObject[], type: string): JsonObject | undefined {
  return items.find((item) => {
    const rawType = item['@type'];
    if (Array.isArray(rawType)) {
      return rawType.map((entry) => String(entry)).includes(type);
    }
    return String(rawType || '') === type;
  });
}

describe('homepage structured data', () => {
  it('contains the required schema blocks for AEO', () => {
    const schema = generateHomepageStructuredData();

    expect(findByType(schema, 'Organization')).toBeTruthy();
    expect(findByType(schema, 'WebPage')).toBeTruthy();
    expect(findByType(schema, 'SoftwareApplication')).toBeTruthy();
    expect(findByType(schema, 'FAQPage')).toBeTruthy();
    expect(findByType(schema, 'WebSite')).toBeTruthy();
    expect(findByType(schema, 'CollectionPage')).toBeTruthy();
    expect(findByType(schema, 'DefinedTermSet')).toBeTruthy();
    expect(findByType(schema, 'Dataset')).toBeTruthy();
  });

  it('anchors entity relationships with canonical ids', () => {
    const schema = generateHomepageStructuredData();
    const org = findByType(schema, 'Organization');
    const webSite = findByType(schema, 'WebSite');
    const webApplication = findByType(schema, 'WebApplication');
    const softwareApp = findByType(schema, 'SoftwareApplication');
    const webPage = findByType(schema, 'WebPage');

    expect(org?.['@id']).toBe(ORGANIZATION_ID);
    expect(webSite?.['@id']).toBe(WEBSITE_ID);
    expect((webSite?.publisher as JsonObject | undefined)?.['@id']).toBe(ORGANIZATION_ID);

    expect(webPage?.['@id']).toBe('https://aivis.biz/#webpage');
    expect((webApplication?.publisher as JsonObject | undefined)?.['@id']).toBe(ORGANIZATION_ID);
    expect(softwareApp?.['@id']).toBe(SOFTWARE_APPLICATION_ID);
  });

  it('keeps SearchAction present on the WebSite schema', () => {
    const schema = generateHomepageStructuredData();
    const webSite = findByType(schema, 'WebSite');
    const potentialAction = (webSite?.potentialAction as JsonObject | undefined) || {};

    expect(potentialAction['@type']).toBe('SearchAction');
    expect(potentialAction.target).toBe(`${BASE_URL}/?target={url}`);
    expect(potentialAction['query-input']).toBe('required name=url');
  });

  it('wires semantic telemetry vectors into the longitudinal dataset', () => {
    const schema = generateHomepageStructuredData();
    const termSet = findByType(schema, 'DefinedTermSet');
    const dataset = findByType(schema, 'Dataset');

    expect(termSet?.['@id']).toBe('https://aivis.biz/#semantic-telemetry-vectors');
    expect(dataset?.['@id']).toBe('https://aivis.biz/#semantic-snapshot-dataset');
    expect(dataset?.temporalCoverage).toBe('P366D');

    const measured = Array.isArray(dataset?.variableMeasured)
      ? (dataset?.variableMeasured as JsonObject[])
      : [];
    expect(measured.length).toBeGreaterThan(0);
    expect(measured[0]?.['@id']).toBeTypeOf('string');
  });
});
