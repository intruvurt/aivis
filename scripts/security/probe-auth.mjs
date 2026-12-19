// Session handling for the two-tenant probe.
//
// A full probe run takes about 17 minutes, longer than one login token lasts.
// When a token expires the server answers 401 TOKEN_EXPIRED. That is not a
// denial, so the probe must sign in again and retry, and must not count the
// 401 as a PASS. If no live login is available the check is SKIP.

export const EXPIRED_MARK = "TOKEN_EXPIRED";

export function isTokenExpired(res) {
  if (!res || res.status !== 401) return false;
  return (
    res.json?.code === EXPIRED_MARK ||
    String(res.text || "").includes(EXPIRED_MARK)
  );
}

// `call(token)` performs one request. `renew(tenant)` signs in again and returns
// a fresh token, or null when no password is stored to sign in with. The
// request is retried at most once.
export async function requestWithRenewal(tenant, call, renew) {
  const first = await call(tenant.token);
  if (!isTokenExpired(first)) return first;
  const fresh = await renew(tenant);
  if (!fresh) return first;
  tenant.token = fresh;
  return call(fresh);
}
