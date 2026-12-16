const defaults = {
  apiBase: 'https://api.aivis.biz',
  token: '',
};

const $ = (id) => document.getElementById(id);
let activeSignals = null;

function setStatus(msg, isError = false) {
  const el = $('status');
  el.textContent = msg;
  el.className = isError ? 'err' : 'ok';
}

async function loadSettings() {
  const saved = await chrome.storage.local.get(['aivis_api_base', 'aivis_token']);
  $('apiBase').value = saved.aivis_api_base || defaults.apiBase;
  $('token').value = saved.aivis_token || defaults.token;
}

async function saveSettings() {
  const apiBase = ($('apiBase').value || '').trim().replace(/\/$/, '');
  const token = ($('token').value || '').trim();
  if (!apiBase) return setStatus('API base URL is required.', true);
  // Plain http would be redirected to https, and fetch turns a redirected POST
  // into a GET, so every action would fail. Only allow http for local dev.
  if (!/^https:\/\//i.test(apiBase) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(apiBase)) {
    return setStatus('API base URL must start with https://', true);
  }
  if (token && !token.startsWith('avis_')) {
    return setStatus('Paste an API key that starts with avis_ (session tokens expire in minutes).', true);
  }
  // Only api.aivis.biz is granted at install. Any other base (local dev,
  // self-hosted) is an optional host permission asked for on this click.
  const origin = `${new URL(apiBase).origin}/*`;
  if (origin !== 'https://api.aivis.biz/*') {
    const granted = await chrome.permissions.request({ origins: [origin] });
    if (!granted) return setStatus(`Permission to reach ${new URL(apiBase).host} was not granted.`, true);
  }
  await chrome.storage.local.set({ aivis_api_base: apiBase, aivis_token: token });
  setStatus('Connection settings saved.');
}

function extractSignals() {
  const title = document.title || '';
  const desc = document.querySelector('meta[name="description"]')?.content || '';
  const canonical = document.querySelector('link[rel="canonical"]')?.href || '';
  const h1Count = document.querySelectorAll('h1').length;
  const schemaCount = document.querySelectorAll('script[type="application/ld+json"]').length;
  const linkCount = document.querySelectorAll('a[href]').length;
  return { url: location.href, title, metaDescription: desc, canonicalUrl: canonical, h1Count, schemaCount, linkCount };
}

async function getActiveSignals() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) throw new Error('No active tab found.');
  const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: extractSignals });
  return result;
}

async function post(route, payload) {
  const { aivis_api_base, aivis_token } = await chrome.storage.local.get(['aivis_api_base', 'aivis_token']);
  const apiBase = (aivis_api_base || defaults.apiBase).replace(/\/$/, '');
  const token = aivis_token || '';
  if (!token) throw new Error('Save an API key first.');
  const res = await fetch(`${apiBase}${route}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(payload),
  });
  const body = await res.json().catch(() => ({}));
  if (res.status === 401) throw new Error(body.error || 'API key rejected (401).');
  if (res.status === 403) throw new Error(body.error || 'Not allowed for this key or plan (403).');
  if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
  return body;
}

async function runAction(label, route, payload) {
  try {
    setStatus(`${label}…`);
    const resp = await post(route, payload);
    setStatus(`${label} complete.`);
    showResult(resp);
  } catch (err) {
    setStatus(`${label} failed: ${err.message}`, true);
    showResult(null);
  }
}

function showResult(resp) {
  const el = $('result');
  if (!resp) { el.hidden = true; el.textContent = ''; return; }
  el.hidden = false;
  el.textContent = JSON.stringify(resp, null, 2);
}

(async () => {
  try {
    await loadSettings();
    $('save').onclick = saveSettings;
    activeSignals = await getActiveSignals();
    $('signals').textContent = JSON.stringify(activeSignals, null, 2);
    $('snapshot').onclick = () => runAction('Snapshot', '/api/extension/page-snapshot', { ...activeSignals, payload: { source: 'extension', capturedAt: new Date().toISOString() } });
    $('audit').onclick = () => runAction('Audit', '/api/extension/start-audit', { url: activeSignals.url });
    $('watch').onclick = () => runAction('Watch URL', '/api/extension/watch-url', { url: activeSignals.url });
    setStatus('Active tab analyzed.');
  } catch (err) {
    $('signals').textContent = `Unable to inspect tab: ${err.message}`;
    setStatus('Initialization failed.', true);
  }
})();
