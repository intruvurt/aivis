export async function loadOpenApiSchema(): Promise<object | null> {
  const url = 'https://api.aivis.biz/api/v1/openapi.json'; // or relative if proxied
  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
    });

    if (res.status === 403 || res.status === 401) {
      console.info('[OpenAPI] Schema requires auth or is restricted');
      return null;
    }
    if (res.status === 404) {
      console.info('[OpenAPI] Schema endpoint not found');
      return null;
    }
    if (!res.ok) {
      console.warn('[OpenAPI] Unexpected status', res.status);
      return null;
    }

    const schema = await res.json();
    return schema;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn('[OpenAPI] Fetch failed', message);
    return null;
  }
}

export async function initApiClient(): Promise<object | null> {
  if (typeof window === 'undefined' || !(window as any).apiAdapters?.length) {
    return null;
  }
  const schema = await loadOpenApiSchema();
  if (!schema) return null;
  // Adapter registration belongs here once an API explorer adapter is configured.
  return schema;
}
