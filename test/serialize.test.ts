import { describe, expect, it } from "vitest";
import { buildRss, escapeXml, plainExcerpt } from "../src/serialize";
import type { Feed } from "../src/parse";

const FEED: Feed = {
  title: "Example <Blog>",
  link: "https://example.com",
  description: "Words & things",
  items: [
    {
      title: "First & Post",
      link: "https://example.com/first",
      guid: "urn:first",
      published: "2026-09-27T10:00:00Z",
      author: "Ann Author",
      categories: ["tech", "rss"],
      descriptionHtml: "<p>The <strong>full</strong> body & more.</p>",
    },
  ],
};

describe("escapeXml", () => {
  it("escapes the five XML specials", () => {
    expect(escapeXml(`a & <b> "c" 'd'`)).toBe(`a &amp; &lt;b&gt; &quot;c&quot; &apos;d&apos;`);
  });
  it("leaves plain text untouched", () => {
    expect(escapeXml("hello world 123")).toBe("hello world 123");
  });
});

describe("buildRss", () => {
  const xml = buildRss(FEED, "https://worker.example/feed?url=x");

  it("emits an RSS 2.0 envelope with content namespace", () => {
    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(xml).toContain('<rss version="2.0"');
    expect(xml).toContain('xmlns:content="http://purl.org/rss/1.0/modules/content/"');
  });

  it("emits channel metadata and a self link", () => {
    expect(xml).toContain("<title>Example &lt;Blog&gt;</title>");
    expect(xml).toContain("<link>https://example.com</link>");
    expect(xml).toContain("<atom:link");
    expect(xml).toContain('href="https://worker.example/feed?url=x"');
  });

  it("emits items with escaped content:encoded, creator, categories, RFC-ish date", () => {
    expect(xml).toContain("<item>");
    expect(xml).toContain("<title>First &amp; Post</title>");
    expect(xml).toContain("<guid isPermaLink=\"false\">urn:first</guid>");
    expect(xml).toContain("<dc:creator>Ann Author</dc:creator>");
    expect(xml).toContain("<category>tech</category>");
    expect(xml).toContain("<category>rss</category>");
    expect(xml).toMatch(/<pubDate>[A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4}/);
    expect(xml).toContain("<content:encoded>");
    expect(xml).toContain("&lt;p&gt;The &lt;strong&gt;full&lt;/strong&gt; body &amp; more.&lt;/p&gt;");
  });

  it("emits a plain-text <description> excerpt alongside content:encoded", () => {
    expect(xml).toContain("<description>The full body &amp; more.</description>");
    // description comes before content:encoded so naive readers see it first
    const descAt = xml.indexOf("<description>");
    const encAt = xml.indexOf("<content:encoded>");
    expect(descAt).toBeGreaterThan(-1);
    expect(descAt).toBeLessThan(encAt);
  });
});

describe("plainExcerpt", () => {
  it("strips tags, decodes entities, collapses whitespace", () => {
    expect(plainExcerpt("<p>Hello  <strong>there</strong> &amp; welcome</p>\n\n<p>friends</p>")).toBe(
      "Hello there & welcome friends",
    );
  });

  it("decodes numeric entities", () => {
    expect(plainExcerpt("caf&#233; &#39;quotes&#39;")).toBe("café 'quotes'");
  });

  it("truncates long bodies at a word boundary with an ellipsis", () => {
    const long = Array.from({ length: 100 }, (_, i) => `word${i}`).join(" ");
    const out = plainExcerpt(long, 40);
    expect(out.length).toBeLessThanOrEqual(42);
    expect(out.endsWith("…")).toBe(true);
    expect(out).not.toMatch(/….*\S/); // nothing after the ellipsis
    expect(out.startsWith("word0")).toBe(true);
  });

  it("passes short bodies through untouched", () => {
    expect(plainExcerpt("short and sweet", 40)).toBe("short and sweet");
  });
});

describe("buildRss — items without any body", () => {
  it("emits no description and no content:encoded when descriptionHtml is absent", () => {
    const bare = buildRss(
      { ...FEED, items: [{ title: "Bare", link: "https://example.com/bare", categories: [] }] },
      "https://worker.example/feed?url=x",
    );
    const item = bare.slice(bare.indexOf("<item>"));
    expect(item).toContain("<title>Bare</title>");
    expect(item).not.toContain("<description>");
    expect(item).not.toContain("<content:encoded>");
  });
});
