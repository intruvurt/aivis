// Builds the HTTPFacilitatorClient config for x402.
//
// Coinbase's CDP facilitator (api.cdp.coinbase.com/platform/v2/x402) rejects
// unauthenticated calls with 401, which made resourceServer.initialize() fail
// at startup and silently disabled x402. When CDP_API_KEY_ID and
// CDP_API_KEY_SECRET are set, each facilitator call gets a short-lived CDP JWT
// bound to its method and path, as Coinbase's own @coinbase/x402 does.
// Other facilitators (e.g. a self-hosted one) are called without auth.

import { generateJwt } from '@coinbase/cdp-sdk/auth';

export const DEFAULT_CDP_FACILITATOR_URL = 'https://api.cdp.coinbase.com/platform/v2/x402';

type AuthHeaders = {
  verify: Record<string, string>;
  settle: Record<string, string>;
  supported: Record<string, string>;
};

export type FacilitatorConfig = {
  url: string;
  createAuthHeaders?: () => Promise<AuthHeaders>;
};

type JwtSigner = (opts: {
  apiKeyId: string;
  apiKeySecret: string;
  requestMethod: string;
  requestHost: string;
  requestPath: string;
  expiresIn?: number;
}) => Promise<string>;

export function getCdpApiKey(env: NodeJS.ProcessEnv = process.env): { id: string; secret: string } | null {
  const id = String(env.CDP_API_KEY_ID || env.CDP_API_KEY_NAME || '').trim();
  // Railway stores multi-line PEM secrets with literal "\n"; restore newlines.
  const secret = String(env.CDP_API_KEY_SECRET || env.CDP_API_KEY_PRIVATE_KEY || '')
    .trim()
    .replace(/\\n/g, '\n');
  return id && secret ? { id, secret } : null;
}

export function isCdpFacilitator(url: string): boolean {
  try {
    return new URL(url).hostname === 'api.cdp.coinbase.com';
  } catch {
    return false;
  }
}

export function buildFacilitatorConfig(
  rawUrl?: string,
  env: NodeJS.ProcessEnv = process.env,
  signJwt: JwtSigner = generateJwt,
): FacilitatorConfig {
  const url = String(rawUrl || DEFAULT_CDP_FACILITATOR_URL).trim().replace(/\/+$/, '');
  if (!isCdpFacilitator(url)) return { url };

  const key = getCdpApiKey(env);
  if (!key) {
    console.warn(
      '[x402] CDP facilitator selected but CDP_API_KEY_ID / CDP_API_KEY_SECRET are not set; facilitator calls will return 401.',
    );
    return { url };
  }

  const { hostname, pathname } = new URL(url);
  const header = async (method: string, endpoint: string) => {
    const token = await signJwt({
      apiKeyId: key.id,
      apiKeySecret: key.secret,
      requestMethod: method,
      requestHost: hostname,
      requestPath: `${pathname}/${endpoint}`,
      expiresIn: 120,
    });
    return { Authorization: `Bearer ${token}` };
  };

  return {
    url,
    createAuthHeaders: async () => {
      const [verify, settle, supported] = await Promise.all([
        header('POST', 'verify'),
        header('POST', 'settle'),
        header('GET', 'supported'),
      ]);
      return { verify, settle, supported };
    },
  };
}
