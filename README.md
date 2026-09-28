# fatfeed 🦀

**Full-text RSS proxy.** Give it any RSS/Atom feed — or an HTML news page that
has no feed at all — and get back RSS with every item fattened to the full
article, extracted straight from the linked page. Born the morning
[morss.it](https://morss.it) died.

Runs on Cloudflare Workers (free tier is plenty), edge-caches aggressively,
and degrades gracefully: an item that can't be extracted keeps its original
summary. Never data loss.

## Usage

Two spellings, same result — use whichever your RSS reader likes:

```
GET /feed?url=<feed-or-page-url>        # query form
GET /feed/<full-feed-or-page-url>       # path form (morss-style)
```

Examples — point your reader at:

```
https://your-worker.your-name.workers.dev/feed?url=https%3A%2F%2Fhnrss.org%2Ffrontpage

https://your-worker.your-name.workers.dev/feed/https://kenyamoja.com/business
```

The path form is the subscription-proof one: readers re-normalize and
re-encode nested query params when you add a feed, which used to produce a
JSON 400 where RSS should be. The worker now decodes over-encoded params
(any number of rounds), every spelling shares one canonical cache entry, and
an upstream hiccup serves the last good copy (kept 24h) instead of an error
— a reader must never see JSON where RSS should be.

- Input: RSS 2.0, Atom, RDF feed — or an HTML listing page (no feed needed:
  fatfeed synthesizes one from the page's items, then fattens each).
- Output: RSS 2.0 — full article HTML in `content:encoded`, plus a
  plain-text `<description>` excerpt of the same body so naive readers and
  bots that only render description work too.
- `GET /` — human-friendly landing page.
- `GET /health` — health probe.
- Response headers tell you what happened:
  `x-fatfeed-items`, `x-fatfeed-fattened`, `x-fatfeed-failed`,
  `x-fatfeed-cache` (`HIT` / `MISS` / `STALE`).

## Deploy your own (2 minutes)

```sh
git clone https://github.com/moneyacademyKE/fatfeed
cd fatfeed
bun install
bunx wrangler deploy
```

That's it. No config, no keys, no database. Point it at any feed.

## How it works

One Worker, five small modules, plain data between them:

```
feed XML ─▶ parse ─▶ [Feed, FeedItem] ─▶ pipeline ─▶ buildRss ─▶ RSS 2.0
                            │                 ▲
                            │                 ┆ fallback
HTML page ─▶ page2feed ─────┴─────────────────┘
                                 │
                                 ▼
                        fetch article page
                                 │
                                 ▼
                    HTMLRewriter extractor
              (article > main/[role=main] > div/section,
               frame-stack scoring, junk dropped)
```

- **parse** — fast-xml-parser → a plain `Feed`/`FeedItem` model. No classes, no
  streams, just data.
- **page2feed** — when the source isn't a feed, one `HTMLRewriter` pass over
  `*` turns an HTML listing page (news-item/story/card class patterns) into the
  same `Feed` model: title anchors, authors, dates, teasers. The innermost
  container wins, so list wrappers never swallow their children. kenyamoja.com,
  which publishes no feed at all, becomes one.
- **extract** — a single-pass `HTMLRewriter` handler on `*` keeps a frame
  stack; text is attributed to its direct parent so sidebars/nav/footer never
  leak into the article. Candidates are scored (semantic tiers first, then
  class-name hints), the winner's buffer is the output. Links and images are
  absolutized; `og:title`/`og:image` are captured.
- **pipeline** — batched concurrency (4 at a time, 20 items by default),
  injectable fetcher so tests never touch the network. Extraction only
  replaces an item body when it carries more real text than the original.
  Fallback beats failure.
- **cache** — `caches.default`, 15-minute TTL. Cold fetch of a 20-item feed:
  ~5–16s. Warm: ~17ms.

## Development

```sh
bun install
bun run test        # 53 specs, runs in workerd via @cloudflare/vitest-plugin
bunx tsc --noEmit   # strict types
bun run dev         # wrangler dev on :8787
```

The test suite includes real-world regression fixtures — a 294KB
Cloudflare-blog page (lol-html's `onEndTag` throws on self-closing SVG
elements, which silently killed extraction on a whole class of real pages
until live-fire testing caught it) and a captured kenyamoja.com listing page
(50 items, the HTML-page→feed path).

## Limits (Cloudflare free tier)

- 50 subrequests per invocation → `maxItems: 20` default is comfortable.
- 10s timeout per article fetch; items that miss keep their teaser.
- Feed size capped at 5MB; page input capped at 2MB.

## License

MIT — see [LICENSE](LICENSE).
