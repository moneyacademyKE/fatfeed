import { describe, expect, it } from "vitest";
import { extractArticle } from "../src/extract";
import page from "./fixtures/cloudflare-blog.html?raw";

describe("real-world page: cloudflare blog", () => {
  it("extracts the article (regression: full-text feeds depend on this path)", async () => {
    const out = await extractArticle(page, "https://blog.cloudflare.com/x/");
    expect(out).not.toBeNull();
    expect(out!.html.length).toBeGreaterThan(2000);
    expect(out!.title).toBeTruthy();
  });
});
