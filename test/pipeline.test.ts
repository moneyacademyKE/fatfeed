import { describe, expect, it } from "vitest";
import { fattenFeed } from "../src/pipeline";
import type { ArticleFetcher } from "../src/pipeline";
import kenyamoja from "./fixtures/kenyamoja.html?raw";

const FEED = `<?xml version="1.0"?>
<rss version="2.0"><channel>
<title>Partial Feed</title><link>https://ex.com</link><description>d</description>
<item><title>Has article</title><link>https://ex.com/one</link><description>teaser one</description></item>
<item><title>Blocked site</title><link>https://ex.com/two</link><description>teaser two</description></item>
</channel></rss>`;

const ARTICLE_HTML = `<!doctype html><html><head><title>t</title></head><body>
<article class="post"><p>${"Full article body text, long and rich. ".repeat(30)}</p></article>
</body></html>`;

describe("fattenFeed", () => {
  it("fattens extractable items and falls back on the original description otherwise", async () => {
    const fetcher: ArticleFetcher = async (url) => {
      if (url === "https://ex.com/one") {
        return new Response(ARTICLE_HTML, { headers: { "content-type": "text/html" } });
      }
      return null; // site blocked / fetch failed
    };

    const res = await fattenFeed(FEED, "https://ex.com/feed", "https://w.example/feed?url=x", fetcher, { maxItems: 10, concurrency: 2 });

    expect(res.total).toBe(2);
    expect(res.fattened).toBe(1);
    expect(res.failed).toBe(1);

    expect(res.rss).toContain("<?xml");
    expect(res.rss).toContain("<rss version=\"2.0\"");
    expect(res.rss).toContain("Full article body text");
    expect(res.rss).toContain("teaser two"); // fallback preserved
    expect(res.rss).not.toContain("teaser one"); // replaced, not kept alongside
    expect(res.rss).toContain("<!-- fatfeed:");
  });

  it("uses a conservative default item cap", async () => {
    const links = Array.from({ length: 15 }, (_, i) => `<item><title>${i}</title><link>https://ex.com/${i}</link></item>`).join("");
    const seen: string[] = [];
    const fetcher = async (url: string) => {
      seen.push(url);
      return new Response(`<html><body><article>${url} full text</article></body></html>`);
    };
    const res = await fattenFeed(`<rss><channel>${links}</channel></rss>`, "https://ex.com/feed", "https://w.example/f", fetcher);
    expect(res.total).toBe(12);
    expect(seen).toHaveLength(12);
  });

  it("honors maxItems", async () => {
    const fetcher: ArticleFetcher = async () => new Response(ARTICLE_HTML, { headers: { "content-type": "text/html" } });
    const res = await fattenFeed(FEED, "https://ex.com/feed", "https://w.example/f", fetcher, { maxItems: 1 });
    expect(res.total).toBe(1);
    expect(res.rss).toContain("Has article");
    expect(res.rss).not.toContain("Blocked site");
  });

  it("keeps items without a link untouched", async () => {
    const noLink = FEED.replace("<link>https://ex.com/two</link>", "");
    const fetcher: ArticleFetcher = async () => {
      throw new Error("should not be called for linkless items");
    };
    const res = await fattenFeed(noLink, "https://ex.com/feed", "https://w.example/f", fetcher, { maxItems: 10 });
    expect(res.fattened).toBe(0);
    expect(res.rss).toContain("teaser two");
  });

  it("treats HTML listing pages as feeds (morss parity)", async () => {
    const fetcher: ArticleFetcher = async () => null; // offline: teasers survive
    const res = await fattenFeed(kenyamoja, "https://kenyamoja.com/business", "https://w.example/f", fetcher, { maxItems: 5 });
    expect(res.total).toBe(5);
    expect(res.rss).toContain("Business | KenyaMOJA.com");
    expect(res.rss).toContain("NDOC Steps Up Flood Response");
    expect(res.rss).toContain("Kenya is stepping up preparations");
  });

  it("rejects a source that is neither feed nor listing page", async () => {
    const fetcher: ArticleFetcher = async () => null;
    await expect(
      fattenFeed("<html><body><p>just text</p></body></html>", "https://ex.com/x", "https://w.example/f", fetcher),
    ).rejects.toThrow(/not a feed/i);
  });

  it("keeps the original teaser when extraction is not richer", async () => {
    // >250 text chars so extraction SUCCEEDS, but shorter than the teaser.
    const STUB_HTML = `<!doctype html><html><body>
<article><p>${"Padded article body text, enough to pass the extractor. ".repeat(6)}</p></article>
</body></html>`;
    const teaser =
      ("A teaser deliberately much longer than the extracted article body, so the " +
        "richness guard must keep it rather than evict it for something worse. ").repeat(3);
    const stubFeed = FEED.replace("teaser one", teaser);
    const fetcher: ArticleFetcher = async (url) => {
      if (url === "https://ex.com/one") {
        return new Response(STUB_HTML, { headers: { "content-type": "text/html" } });
      }
      return null;
    };
    const res = await fattenFeed(stubFeed, "https://ex.com/feed", "https://w.example/f", fetcher, { maxItems: 10 });
    expect(res.fattened).toBe(0);
    expect(res.rss).toContain("A teaser deliberately much longer");
    expect(res.rss).not.toContain("Padded article body text");
  });
});
