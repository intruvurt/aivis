import { describe, expect, it } from 'vitest';
import { generateHomepageStructuredData } from './homepage.schema';
import {
  BASE_URL,
  ORGANIZATION_ID,
  SOFTWARE_APPLICATION_ID,
  WEBSITE_ID,
} from '../lib/seoSchema';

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
    expect(findByType(schema, 'SoftwareApplication')).toBeTruthy();
    expect(findByType(schema, 'FAQPage')).toBeTruthy();
    expect(findByType(schema, 'WebSite')).toBeTruthy();
  });

  it('anchors entity relationships with canonical ids', () => {
    const schema = generateHomepageStructuredData();
    const org = findByType(schema, 'Organization');
    const webSite = findByType(schema, 'WebSite');
    const webApplication = findByType(schema, 'WebApplication');
    const softwareApp = findByType(schema, 'SoftwareApplication');

    expect(org?.['@id']).toBe(ORGANIZATION_ID);
    expect(webSite?.['@id']).toBe(WEBSITE_ID);
    expect((webSite?.publisher as JsonObject | undefined)?.['@id']).toBe(ORGANIZATION_ID);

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
});
