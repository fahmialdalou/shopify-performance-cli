export type RequestCategory =
  | 'document'
  | 'theme'
  | 'shopify-files'
  | 'shopify-platform'
  | 'app-extension'
  | 'app-proxy'
  | 'first-party-other'
  | 'third-party';

export const CATEGORY_LABELS: Record<RequestCategory, string> = {
  document: 'HTML document',
  theme: 'Theme assets',
  'shopify-files': 'Store files and product media',
  'shopify-platform': 'Shopify platform scripts and fonts',
  'app-extension': 'App embeds and blocks',
  'app-proxy': 'App proxy',
  'first-party-other': 'Other first-party',
  'third-party': 'Third-party',
};

/**
 * Groups a request by where it comes from on a Shopify storefront. Based on URL conventions, not
 * on response headers, so it is a heuristic: a custom CDN or a headless storefront is reported as
 * first-party or third-party.
 */
export function classifyRequest(requestUrl: string, pageUrl: string): RequestCategory {
  let request: URL;
  let page: URL;
  try {
    request = new URL(requestUrl);
    page = new URL(pageUrl);
  } catch {
    return 'third-party';
  }
  if (request.origin === page.origin && request.pathname === page.pathname && request.search === page.search)
    return 'document';
  const path = request.pathname;
  if (request.hostname === 'cdn.shopify.com') {
    if (path.startsWith('/extensions/')) return 'app-extension';
    if (path.startsWith('/s/files/')) return 'shopify-files';
    return 'shopify-platform';
  }
  if (request.hostname !== page.hostname) return 'third-party';
  if (path.startsWith('/cdn/shop/t/')) return 'theme';
  if (path.startsWith('/cdn/shop/')) return 'shopify-files';
  if (path.startsWith('/cdn/shopifycloud/') || path.startsWith('/cdn/fonts/')) return 'shopify-platform';
  if (/^\/(apps|a|community|tools)\//.test(path)) return 'app-proxy';
  return 'first-party-other';
}

export function looksLikeShopify(categories: RequestCategory[]): boolean {
  return categories.some((category) =>
    ['theme', 'shopify-files', 'shopify-platform', 'app-extension'].includes(category),
  );
}
