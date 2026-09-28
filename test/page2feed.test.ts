import { describe, expect, it } from "vitest";
import { pageToFeed } from "../src/page2feed";
import page from "./fixtures/kenyamoja.html?raw";

const URL_ = "https://kenyamoja.com/business";

describe("page2feed: real kenyamoja.com/business listing page", () => {
  it("finds all 50 news items", async () => {
    const feed = await pageToFeed(page, URL_);
    expect(feed.items.length).toBe(50);
  });

  it("extracts link, author and teaser of the first item", async () => {
    const feed = await pageToFeed(page, URL_);
    const first = feed.items[0];
    expect(first.link).toMatch(/^https:\/\/businesstoday\.co\.ke\/ndoc-steps-up-flood-response/);
    expect(first.author).toBe("Business Today");
    expect(first.descriptionHtml).toContain("Kenya is stepping up preparations");
  });

  it("strips the author prefix and arrow from titles, decodes entities", async () => {
    const feed = await pageToFeed(page, URL_);
    expect(feed.items[0].title).toBe(
      "NDOC Steps Up Flood Response as Counties Prepare for Heavy El Niño Rains",
    );
    // second item's source has &#039; as apostrophe
    expect(feed.items[1].title).toContain("Muranga's Kiganda becomes Africa");
    expect(feed.items[1].title).not.toContain("→");
  });

  it("parses '28 Sep 2026' style dates into ISO with EAT offset", async () => {
    const feed = await pageToFeed(page, URL_);
    expect(feed.items[0].published).toBe("2026-09-28T00:00:00+03:00");
    const late = feed.items.find((i) => i.published?.startsWith("2026-09-27"));
    expect(late).toBeTruthy();
  });

  it("has no duplicate links and keeps document order (newest first)", async () => {
    const feed = await pageToFeed(page, URL_);
    const links = feed.items.map((i) => i.link);
    expect(new Set(links).size).toBe(links.length);
    // the page lists 28 Sep items before 27 Sep ones
    const firstIdx = feed.items.findIndex((i) => i.published?.startsWith("2026-09-28"));
    const laterIdx = feed.items.findIndex((i) => i.published?.startsWith("2026-09-27"));
    expect(firstIdx).toBeLessThan(laterIdx);
  });

  it("sets guid to the link and no categories", async () => {
    const feed = await pageToFeed(page, URL_);
    expect(feed.items[0].guid).toBe(feed.items[0].link);
    expect(feed.items[0].categories).toEqual([]);
  });

  it("feed metadata comes from the page", async () => {
    const feed = await pageToFeed(page, URL_);
    expect(feed.title).toBe("Business | KenyaMOJA.com");
    expect(feed.link).toBe(URL_);
    expect(feed.description).toContain(URL_);
  });

  it("returns zero items for a page without news structure", async () => {
    const feed = await pageToFeed(
      "<html><body><nav><a href='/about'>About us</a></nav><p>hello</p></body></html>",
      "https://example.com/",
    );
    expect(feed.items).toEqual([]);
  });
});
