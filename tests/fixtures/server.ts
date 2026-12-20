import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { deflateSync } from 'node:zlib';

/**
 * A local storefront with two versions of the same product page. `/before` has the problems
 * Shopify themes commonly ship with; `/after` fixes them. Assets on `localhost` stand in for a
 * third-party app host, the page itself is served from 127.0.0.1.
 */

function crc32(buffer: Buffer): number {
  let crc = ~0;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return ~crc >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function png(width: number, height: number, level: number): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  const raw = Buffer.alloc((width * 3 + 1) * height);
  let seed = 7;
  for (let y = 0; y < height; y++) {
    const row = y * (width * 3 + 1);
    for (let x = 0; x < width; x++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      const noise = seed % 24;
      raw[row + 1 + x * 3] = 40 + ((x * 120) / width + noise) | 0;
      raw[row + 2 + x * 3] = 70 + ((y * 90) / height + noise) | 0;
      raw[row + 3 + x * 3] = 110 + noise;
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const HERO_LARGE = png(1800, 1000, 1);
const HERO_SMALL = png(720, 400, 9);

const PRODUCT = `
  <main>
    <h1>Merino Crew Sweater</h1>
    <p class="price">€89.00</p>
    <p>Knitted from 100% merino wool, with ribbed cuffs and a relaxed fit that layers over a shirt. ${'Soft, warm and breathable. '.repeat(12)}</p>
    <button type="button">Add to cart</button>
  </main>`;

function before(appOrigin: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Merino Crew Sweater (before)</title>
<link rel="stylesheet" href="/cdn/shop/t/1/assets/theme.css?delay=400">
<script src="${appOrigin}/apps/reviews/widget.js?delay=300"></script>
<script>window.Shopify = { shop: 'fixture-store.myshopify.com', theme: { name: 'Fixture', role: 'main' } };</script>
</head>
<body>
<header class="site-header">Fixture Store</header>
<img class="hero" src="/cdn/shop/files/hero-large.png" alt="Merino sweater on a chair" loading="lazy">
${PRODUCT}
<section class="recommendations" style="min-height:1200px"><h2>You may also like</h2></section>
<section id="reviews" style="min-height:400px"><h2>Reviews</h2></section>
<script>
  setTimeout(() => {
    const bar = document.createElement('div');
    bar.className = 'announcement';
    bar.textContent = 'Free shipping on orders over €50';
    document.body.prepend(bar);
  }, 600);
</script>
</body>
</html>`;
}

function after(appOrigin: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Merino Crew Sweater (after)</title>
<link rel="preload" as="image" href="/cdn/shop/files/hero-small.png" fetchpriority="high">
<style>body{margin:0;font:16px/1.5 system-ui,sans-serif;color:#1d1d1f}.announcement{height:40px;background:#f3efe8;display:flex;align-items:center;justify-content:center}.site-header{padding:16px 24px;font-weight:600}.hero{display:block;width:100%;height:auto}main{padding:24px}button{padding:12px 20px}</style>
<link rel="stylesheet" href="/cdn/shop/t/1/assets/theme.css?delay=400" media="print" onload="this.media='all'">
<script>window.Shopify = { shop: 'fixture-store.myshopify.com', theme: { name: 'Fixture', role: 'main' } };</script>
</head>
<body>
<div class="announcement">Free shipping on orders over €50</div>
<header class="site-header">Fixture Store</header>
<img class="hero" src="/cdn/shop/files/hero-small.png" alt="Merino sweater on a chair" width="720" height="400" fetchpriority="high">
${PRODUCT}
<section class="recommendations" style="min-height:1200px"><h2>You may also like</h2></section>
<section id="reviews" style="min-height:400px"><h2>Reviews</h2></section>
<script>
  new IntersectionObserver((entries, observer) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    observer.disconnect();
    const script = document.createElement('script');
    script.src = '${appOrigin}/apps/reviews/widget.js?delay=300';
    document.body.append(script);
  }).observe(document.getElementById('reviews'));
</script>
</body>
</html>`;
}

const CSS =
  'body{margin:0;font:16px/1.5 system-ui,sans-serif;color:#1d1d1f}.announcement{padding:24px;font-size:18px;background:#f3efe8;text-align:center}.site-header{padding:16px 24px;font-weight:600}.hero{display:block;width:100%}main{padding:24px}button{padding:12px 20px}';

/** Blocks the main thread, like a review widget that renders synchronously. */
const WIDGET = 'const end = performance.now() + 250; while (performance.now() < end) {} window.reviewsLoaded = true;';

export type FixtureServer = { origin: string; appOrigin: string; close: () => Promise<void> };

export type FixtureOptions = { port?: number; host?: string; appOrigin?: string };

export async function startFixture(options: FixtureOptions = {}): Promise<FixtureServer> {
  const { port = 0, host = '127.0.0.1' } = options;
  let appOrigin = '';
  const server: Server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://fixture');
    const delay = Number(url.searchParams.get('delay') ?? 0);
    const send = (status: number, type: string, body: string | Buffer, cache = 'no-cache') =>
      setTimeout(() => {
        response.writeHead(status, { 'content-type': type, 'cache-control': cache });
        response.end(body);
      }, delay);
    switch (url.pathname) {
      case '/':
      case '/products/merino-crew':
      case '/before':
        return send(200, 'text/html; charset=utf-8', before(appOrigin));
      case '/after':
        return send(200, 'text/html; charset=utf-8', after(appOrigin));
      case '/cdn/shop/t/1/assets/theme.css':
        return send(200, 'text/css', CSS, 'public, max-age=31536000');
      case '/apps/reviews/widget.js':
        return send(200, 'text/javascript', WIDGET, 'public, max-age=300');
      case '/cdn/shop/files/hero-large.png':
        return send(200, 'image/png', HERO_LARGE, 'public, max-age=31536000');
      case '/cdn/shop/files/hero-small.png':
        return send(200, 'image/png', HERO_SMALL, 'public, max-age=31536000');
      default:
        return send(404, 'text/plain', 'Not found');
    }
  });
  await new Promise<void>((resolve) => server.listen(port, host, resolve));
  const { port: actual } = server.address() as AddressInfo;
  appOrigin = options.appOrigin ?? `http://localhost:${String(actual)}`;
  return {
    origin: `http://127.0.0.1:${String(actual)}`,
    appOrigin,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

if (import.meta.url === `file://${process.argv[1] ?? ''}`) {
  const fixture = await startFixture({
    port: Number(process.env['PORT'] ?? 4600),
    host: process.env['HOST'] ?? '127.0.0.1',
    ...(process.env['APP_ORIGIN'] ? { appOrigin: process.env['APP_ORIGIN'] } : {}),
  });
  process.stdout.write(`Fixture store: ${fixture.origin}/before and ${fixture.origin}/after\n`);
}
