import { describe, expect, it } from "vitest";
import { parseFeed } from "../src/parse";

const RSS = `<?xml version="1.0"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/">
<channel>
  <title>Example Blog</title>
  <link>https://example.com</link>
  <description>Words about things</description>
  <item>
    <title>First &amp; Post</title>
    <link>https://example.com/first</link>
    <guid isPermaLink="false">urn:first</guid>
    <pubDate>Mon, 27 Sep 2026 10:00:00 GMT</pubDate>
    <dc:creator>Ann Author</dc:creator>
    <category>tech</category>
    <category>rss</category>
    <description>Truncated teaser…</description>
    <content:encoded><![CDATA[<p>The <strong>full</strong> body.</p>]]></content:encoded>
  </item>
  <item>
    <title>Second Post</title>
    <link>https://example.com/second</link>
    <description>Bare summary only</description>
  </item>
</channel>
</rss>`;

const ATOM = `<?xml version="1.0"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Atom Example</title>
  <link rel="alternate" href="https://atom.example.com"/>
  <updated>2026-09-27T12:00:00Z</updated>
  <entry>
    <id>urn:one</id>
    <title>Entry One</title>
    <link rel="self" href="https://atom.example.com/one.xml"/>
    <link rel="alternate" href="https://atom.example.com/one"/>
    <updated>2026-09-26T09:30:00Z</updated>
    <author><name>Bob</name></author>
    <summary>Just a summary</summary>
  </entry>
</feed>`;

describe("parseFeed", () => {
  it("parses RSS 2.0 with namespaces, full content, and categories", () => {
    const feed = parseFeed(RSS);
    expect(feed.title).toBe("Example Blog");
    expect(feed.link).toBe("https://example.com");
    expect(feed.description).toBe("Words about things");
    expect(feed.items).toHaveLength(2);

    const [a, b] = feed.items;
    expect(a.title).toBe("First & Post");
    expect(a.link).toBe("https://example.com/first");
    expect(a.guid).toBe("urn:first");
    expect(a.author).toBe("Ann Author");
    expect(a.categories).toEqual(["tech", "rss"]);
    expect(a.descriptionHtml).toContain("<strong>full</strong>");

    expect(b.title).toBe("Second Post");
    expect(b.descriptionHtml).toBe("Bare summary only");
    expect(b.categories).toEqual([]);
  });

  it("keeps a single item as an array (isArray edge)", () => {
    const one = RSS.replace(/<item>[\s\S]*<\/item>\s*<item>[\s\S]*<\/item>/, (m) => m.split("<item>")[0] + "<item>" + m.split("<item>")[1]);
    // simpler: parse a genuinely single-item feed
    const single = `<?xml version="1.0"?><rss version="2.0"><channel><title>S</title><item><title>Only</title><link>https://x.com/1</link></item></channel></rss>`;
    const feed = parseFeed(single);
    expect(Array.isArray(feed.items)).toBe(true);
    expect(feed.items).toHaveLength(1);
    expect(feed.items[0].title).toBe("Only");
    // the mangled variant collapses to one item and must still parse to an array
    const oneFeed = parseFeed(one);
    expect(Array.isArray(oneFeed.items)).toBe(true);
    expect(oneFeed.items).toHaveLength(1);
  });

  it("parses Atom: alternate link, author name, summary as body", () => {
    const feed = parseFeed(ATOM);
    expect(feed.title).toBe("Atom Example");
    expect(feed.items).toHaveLength(1);
    const e = feed.items[0];
    expect(e.link).toBe("https://atom.example.com/one");
    expect(e.guid).toBe("urn:one");
    expect(e.author).toBe("Bob");
    expect(e.published).toBe("2026-09-26T09:30:00Z");
    expect(e.descriptionHtml).toBe("Just a summary");
  });

  it("rejects non-feed XML", () => {
    expect(() => parseFeed("<html><body>nope</body></html>")).toThrow();
    expect(() => parseFeed("")).toThrow();
  });
});
