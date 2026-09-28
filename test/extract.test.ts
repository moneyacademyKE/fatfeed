import { describe, expect, it } from "vitest";
import { extractArticle } from "../src/extract";

const PAGE = `<!doctype html>
<html><head>
<title>How feeds died | Site</title>
<meta property="og:title" content="How feeds died">
<meta property="og:image" content="/img/cover.jpg">
</head>
<body>
<header><h1>Site</h1></header>
<nav><a href="/a">Nav A</a> <a href="/b">Nav B</a></nav>
<div class="wrapper">
  <div class="sidebar promo">
    <p>${"Sidebar junk ".repeat(60)}</p>
    <p>${"Newsletter signup and related links ".repeat(20)}</p>
  </div>
  <article class="post-content entry-content">
    <h1>How feeds died</h1>
    <p>RSS feeds that truncate to a two-line teaser are hostility toward readers.
       This paragraph is long enough to matter for scoring, and it mentions
       <a href="/rel/link">a relative link</a> that must come back absolute.</p>
    <p>A second paragraph carries <strong>bold text</strong> and an
       <img src="pic.png" alt="a picture"> inline image.</p>
    <ul><li>alpha item</li><li>beta item</li></ul>
    <blockquote><p>Quoted wisdom here.</p></blockquote>
    <pre><code>const x = 1 &lt; 2</code></pre>
    <figcaption>Caption under figure</figcaption>
  </article>
</div>
<footer><p>(c) Site — all rights reserved — contact us — privacy policy</p></footer>
</body></html>`;

const DIV_ONLY = `<!doctype html>
<html><head><title>Plain page</title></head><body>
<div class="menu">${"menu noise ".repeat(40)}</div>
<div id="content"><p>${"Real article text that is long and dense. ".repeat(40)}</p></div>
</body></html>`;

const TINY = `<!doctype html><html><body><div><p>Too small.</p></div></body></html>`;

describe("extractArticle", () => {
  it("extracts the article body, not chrome", async () => {
    const out = await extractArticle(PAGE, "https://ex.com/posts/how-feeds-died");
    expect(out).not.toBeNull();
    expect(out!.html).toContain("hostility toward readers");
    expect(out!.html).toContain("Quoted wisdom here.");
    expect(out!.html).toContain("alpha item");
    expect(out!.html).toContain("beta item");
    expect(out!.html).toContain("const x = 1 &lt; 2");
    expect(out!.html).toContain("Caption under figure");
    expect(out!.html).not.toContain("Sidebar junk");
    expect(out!.html).not.toContain("Newsletter signup");
    expect(out!.html).not.toContain("Nav A");
    expect(out!.html).not.toContain("all rights reserved");
    expect(out!.html).not.toContain("Site</a>"); // header h1 "Site" not carried as content
  });

  it("absolutizes links and images", async () => {
    const out = await extractArticle(PAGE, "https://ex.com/posts/how-feeds-died");
    expect(out!.html).toContain('<a href="https://ex.com/rel/link">a relative link</a>');
    expect(out!.html).toContain('<img src="https://ex.com/posts/pic.png" alt="a picture">');
  });

  it("groups consecutive list items into one list", async () => {
    const out = await extractArticle(PAGE, "https://ex.com/x");
    const m = out!.html.match(/<ul>[\s\S]*<\/ul>/);
    expect(m).not.toBeNull();
    expect(m![0]).toContain("<li>alpha item</li>");
    expect(m![0]).toContain("<li>beta item</li>");
  });

  it("prefers og:title over the page title", async () => {
    const out = await extractArticle(PAGE, "https://ex.com/x");
    expect(out!.title).toBe("How feeds died");
  });

  it("absolutizes the og:image", async () => {
    const out = await extractArticle(PAGE, "https://ex.com/posts/how-feeds-died");
    expect(out!.image).toBe("https://ex.com/img/cover.jpg");
  });

  it("falls back to a content div when no article tag exists", async () => {
    const out = await extractArticle(DIV_ONLY, "https://ex.com/plain");
    expect(out).not.toBeNull();
    expect(out!.html).toContain("Real article text");
    expect(out!.html).not.toContain("menu noise");
  });

  it("returns null for content-starved pages", async () => {
    expect(await extractArticle(TINY, "https://ex.com/tiny")).toBeNull();
  });
});
