# fatfeed 🦀

**Full-text RSS proxy.** Give it any RSS/Atom feed, get back the same feed with
every item fattened to the full article — extracted straight from the linked
page. Born the morning [morss.it](https://morss.it) died.

Runs on Cloudflare Workers (free tier is plenty), edge-caches aggressively,
and degrades gracefully: an item that can't be extracted keeps its original
summary. Never data loss.

## Usage

```
GET /feed?url=<feed-url>
```

Example — point your reader at:

```
https://your-worker.your-name.workers.dev/feed?url=https%3A%2F%2Fhnrss.org%2Ffrontpage
```

- Input: RSS 2.0, Atom, or RDF feed. Output: RSS 2.0 with `content:encoded`.
- `GET /` — human-friendly landing page.
- `GET /health` — health probe.
- Response headers tell you what happened:
  `x-fatfeed-items`, `x-fatfeed-fattened`, `x-fatfeed-failed`, `x-fatfeed-cache`.

## Deploy your own (2 minutes)

```sh
git clone https://github.com/moneyacademyKE/fatfeed
cd fatfeed
bun install
bunx wrangler deploy
```

That's it. No config, no keys, no database. Point it at any feed.

## How it works

One Worker, four small modules, plain data between them:

```
feed XML ─▶ parse ─▶ [Feed, FeedItem] ─▶ pipeline ─▶ buildRss ─▶ RSS 2.0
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
- **extract** — a single-pass `HTMLRewriter` handler on `*` keeps a frame
  stack; text is attributed to its direct parent so sidebars/nav/footer never
  leak into the article. Candidates are scored (semantic tiers first, then
  class-name hints), the winner's buffer is the output. Links and images are
  absolutized; `og:title`/`og:image` are captured.
- **pipeline** — batched concurrency (4 at a time, 20 items by default),
  injectable fetcher so tests never touch the network. Fallback beats failure.
- **cache** — `caches.default`, 15-minute TTL. Cold fetch of a 20-item feed:
  ~5–16s. Warm: ~17ms.

## Development

```sh
bun install
bun run test        # 20 specs, runs in workerd via @cloudflare/vitest-plugin
bunx tsc --noEmit   # strict types
bun run dev         # wrangler dev on :8787
```

The test suite includes a real 294KB Cloudflare-blog page as a regression
fixture — see `test/fixtures/`. It exists because lol-html's `onEndTag` throws
on self-closing SVG elements, a bug that silently killed extraction on an
entire class of real pages until live-fire testing caught it.

## Limits (Cloudflare free tier)

- 50 subrequests per invocation → `maxItems: 20` default is comfortable.
- 10s timeout per article fetch; items that miss keep their teaser.
- Feed size capped at 5MB; page input capped at 2MB.

## License

MIT — see [LICENSE](LICENSE).
