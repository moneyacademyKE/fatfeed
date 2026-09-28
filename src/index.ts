import { fetchArticle, fetchFeedSource, isFetchableUrl } from "./fetcher";
import { fattenFeed } from "./pipeline";
import { canonicalCacheUrl, resolveTarget } from "./routes";

const CACHE_TTL_SECONDS = 900;

const LANDING = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<title>fatfeed — full-text RSS proxy</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{font:16px/1.6 system-ui,sans-serif;max-width:42rem;margin:3rem auto;padding:0 1rem;color:#111}code{background:#f3f3f3;padding:.15rem .35rem;border-radius:.3rem}h1{margin-bottom:.2rem}a{color:#0366d6}</style>
</head><body>
<h1>fatfeed 🦀</h1>
<p>Give it any RSS/Atom feed — or an HTML news page that has no feed at all —
and get back the same feed with every item's content replaced by the
<strong>full article text</strong>, extracted from the linked page.
An open, self-hostable replacement for morss.it.</p>
<h2>Usage</h2>
<p><code>GET /feed?url=&lt;feed-or-page-url&gt;</code></p>
<p>Example:<br>
<code>https://your-worker.example/feed?url=https%3A%2F%2Fhnrss.org%2Ffrontpage</code><br>
<code>https://your-worker.example/feed?url=https%3A%2F%2Fkenyamoja.com%2Fbusiness</code></p>
<h2>Notes</h2>
<ul>
<li>Output is RSS 2.0 with <code>content:encoded</code> bodies.</li>
<li>Feeds and articles are cached at the edge for 15 minutes.</li>
<li>HTML listing pages without a feed are turned into one, then fattened.</li>
<li>Items that can't be extracted keep their original summary — no data loss.</li>
<li><code>GET /health</code> for a health probe.</li>
</ul>
<p>MIT licensed. Source: <a href="https://github.com/moneyacademyKE/fatfeed">moneyacademyKE/fatfeed</a></p>
</body></html>`;

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });

const rss = (xml: string, stats: { total: number; fattened: number; failed: number }): Response =>
  new Response(xml, {
    headers: {
      "content-type": "application/rss+xml; charset=utf-8",
      "cache-control": `public, max-age=${CACHE_TTL_SECONDS}`,
      "x-fatfeed-items": String(stats.total),
      "x-fatfeed-fattened": String(stats.fattened),
      "x-fatfeed-failed": String(stats.failed),
    },
  });

async function handleFeed(request: Request, ctx: ExecutionContext): Promise<Response> {
  const target = resolveTarget(new URL(request.url).pathname, new URL(request.url).searchParams);
  if (!target) {
    return json(
      {
        error: "missing or unusable target URL",
        example: "/feed?url=https%3A%2F%2Fexample.com%2Ffeed.xml (or /feed/https://example.com/feed.xml)",
      },
      400,
    );
  }

  // All request spellings (query, path, over-encoded) share one cache entry.
  const canonicalUrl = canonicalCacheUrl(request.url);
  const backupUrl = canonicalUrl.replace("/feed?", "/backup?");

  const cache = caches.default;
  const hit = await cache.match(canonicalUrl);
  if (hit) {
    const cached = new Response(hit.body, hit);
    cached.headers.set("x-fatfeed-cache", "HIT");
    return cached;
  }

  // Upstream hiccup? Serve the last good copy (kept for 24h) instead of a
  // JSON error — a reader that sees JSON where RSS should be drops the feed.
  const serveStale = async (): Promise<Response | null> => {
    const prev = await cache.match(backupUrl);
    if (!prev) return null;
    const stale = new Response(prev.body, prev);
    stale.headers.set("x-fatfeed-cache", "STALE");
    stale.headers.set("cache-control", "public, max-age=300");
    return stale;
  };

  const source = await fetchFeedSource(target);
  if ("error" in source) {
    const stale = await serveStale();
    if (stale) return stale;
    return json({ error: source.error }, source.status);
  }

  let result;
  try {
    result = await fattenFeed(
      source.xml,
      target,
      canonicalUrl,
      (u) => (isFetchableUrl(u) ? fetchArticle(u) : Promise.resolve(null)),
    );
  } catch (err) {
    const stale = await serveStale();
    if (stale) return stale;
    return json({ error: `not a feed: ${(err as Error).message}` }, 502);
  }

  const out = rss(result.rss, result);
  out.headers.set("x-fatfeed-cache", "MISS");
  ctx.waitUntil(cache.put(canonicalUrl, out.clone()));

  const backup = new Response(out.clone().body, out);
  backup.headers.set("cache-control", "public, max-age=86400");
  ctx.waitUntil(cache.put(backupUrl, backup));
  return out;
}

export default {
  async fetch(request: Request, _env: unknown, ctx: ExecutionContext): Promise<Response> {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return json({ error: "method not allowed" }, 405);
    }
    const path = new URL(request.url).pathname;
    switch (path) {
      case "/":
        return new Response(LANDING, {
          headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=3600" },
        });
      case "/health":
        return json({ ok: true, service: "fatfeed", version: "0.2.1" });
      default:
        if (path === "/feed" || path.startsWith("/feed/")) return handleFeed(request, ctx);
        return json({ error: "not found", hint: "GET /feed?url=<feed-url> or /feed/<feed-url>" }, 404);
    }
  },
} satisfies ExportedHandler;
