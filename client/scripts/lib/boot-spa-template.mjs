/* eslint-env node */
// Turns a standalone prerender template (pricing-static.html, methodology-static.html)
// into a page that serves the same crawler HTML *and* boots the React app for people.
//
// Why: Cloudflare Pages serves /pricing/index.html for a direct visit to /pricing.
// Those templates shipped with no app script, so anyone arriving from search, email
// or a shared link saw a bare white page with no header, sign-up or checkout.
// Here we (1) copy the built app's module script, modulepreload and stylesheet tags
// from dist/index.html into the template head, (2) wrap the template body in
// <div id="root"> so ReactDOM.createRoot replaces it once the app loads, and
// (3) scope the template's own <style> rules under a wrapper class so they can't
// restyle the app (body background, nav, table, h1) after it mounts.

export const STATIC_SCOPE_CLASS = 'prerender-static';

/** Asset tags the built SPA needs to boot, taken from Vite's dist/index.html. */
export function extractAppAssetTags(baseHtml) {
  if (typeof baseHtml !== 'string' || !baseHtml) {
    throw new Error('[boot-spa-template] baseHtml must be a non-empty string');
  }
  const tags = baseHtml.match(
    /<script\b[^>]*\btype="module"[^>]*\bsrc="[^"]+"[^>]*><\/script>|<link\b[^>]*\brel="(?:modulepreload|stylesheet)"[^>]*>/g
  );
  const list = (tags || []).filter((tag) => /\/assets\//.test(tag));
  if (!list.some((tag) => tag.startsWith('<script'))) {
    throw new Error('[boot-spa-template] no app module script found in dist/index.html');
  }
  return list;
}

function scopeSelector(selector, scope) {
  const s = selector.trim();
  if (!s) return s;
  if (s === ':root' || s === 'html' || s === 'body') return scope;
  if (/^(?:html|body)\b/.test(s)) return s.replace(/^(?:html|body)\b/, scope);
  return `${scope} ${s}`;
}

/** Prefix every selector in a stylesheet with `.scope`, recursing into @media/@supports. */
export function scopeCss(css, scopeClass = STATIC_SCOPE_CLASS) {
  const scope = `.${scopeClass}`;
  let out = '';
  let i = 0;
  while (i < css.length) {
    const open = css.indexOf('{', i);
    if (open === -1) {
      out += css.slice(i);
      break;
    }
    const prelude = css.slice(i, open);
    // Find the matching close brace.
    let depth = 1;
    let j = open + 1;
    while (j < css.length && depth > 0) {
      if (css[j] === '{') depth += 1;
      else if (css[j] === '}') depth -= 1;
      j += 1;
    }
    const body = css.slice(open + 1, j - 1);
    const trimmed = prelude.trim();
    if (/^@(?:media|supports|layer|container)\b/.test(trimmed)) {
      out += `${prelude}{${scopeCss(body, scopeClass)}}`;
    } else if (trimmed.startsWith('@')) {
      // @keyframes, @font-face, @page: leave untouched.
      out += `${prelude}{${body}}`;
    } else {
      const leading = prelude.match(/^\s*/)[0];
      const scoped = trimmed
        .split(',')
        .map((sel) => scopeSelector(sel, scope))
        .join(', ');
      out += `${leading}${scoped} {${body}}`;
    }
    i = j;
  }
  return out;
}

/**
 * Make a standalone template boot the SPA. Idempotent: a template that already
 * has <div id="root"> is returned with only missing asset tags added.
 */
export function bootSpaOverTemplate(templateHtml, baseHtml, scopeClass = STATIC_SCOPE_CLASS) {
  if (typeof templateHtml !== 'string' || !templateHtml.includes('</head>')) {
    throw new Error('[boot-spa-template] template must be an HTML document with </head>');
  }
  const assetTags = extractAppAssetTags(baseHtml).filter((tag) => !templateHtml.includes(tag));

  let html = templateHtml.replace(/<style>([\s\S]*?)<\/style>/g, (_m, css) => {
    return `<style>${scopeCss(css, scopeClass)}</style>`;
  });

  if (assetTags.length) {
    html = html.replace('</head>', `    ${assetTags.join('\n    ')}\n  </head>`);
  }

  if (!/<div id="root"/.test(html)) {
    html = html.replace(
      /<body([^>]*)>([\s\S]*?)<\/body>/,
      (_m, attrs, inner) =>
        `<body${attrs}>\n    <div id="root"><div class="${scopeClass}">${inner}</div></div>\n  </body>`
    );
    if (!/<div id="root"/.test(html)) {
      throw new Error('[boot-spa-template] template has no <body> to wrap');
    }
  }
  return html;
}
