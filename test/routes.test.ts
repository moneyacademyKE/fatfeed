import { describe, expect, it } from "vitest";
import { canonicalCacheUrl, resolveTarget } from "../src/routes";

const params = (url: string | null): URLSearchParams => {
  const p = new URLSearchParams();
  if (url !== null) p.set("url", url);
  return p;
};

describe("resolveTarget — query param form", () => {
  it("accepts a plain unencoded url param", () => {
    expect(resolveTarget("/feed", params("https://kenyamoja.com/business"))).toBe(
      "https://kenyamoja.com/business",
    );
  });

  it("accepts a once-encoded url param (the canonical fatfeed form)", () => {
    expect(resolveTarget("/feed", params("https%3A%2F%2Fkenyamoja.com%2Fbusiness"))).toBe(
      "https://kenyamoja.com/business",
    );
  });

  it("accepts a DOUBLE-encoded url param (what readers re-encode to)", () => {
    expect(
      resolveTarget("/feed", params("https%253A%252F%252Fkenyamoja.com%252Fbusiness")),
    ).toBe("https://kenyamoja.com/business");
  });

  it("accepts a TRIPLE-encoded url param", () => {
    expect(
      resolveTarget("/feed", params("https%25253A%25252F%25252Fkenyamoja.com%25252Fbusiness")),
    ).toBe("https://kenyamoja.com/business");
  });

  it("accepts the half-mangled validator form (encoded colon, raw slashes)", () => {
    expect(resolveTarget("/feed", params("https%3A//kenyamoja.com/business"))).toBe(
      "https://kenyamoja.com/business",
    );
  });

  it("trims whitespace around the url param", () => {
    expect(resolveTarget("/feed", params(" https://example.com/feed.xml "))).toBe(
      "https://example.com/feed.xml",
    );
  });

  it("returns null for garbage", () => {
    expect(resolveTarget("/feed", params("not a url"))).toBeNull();
  });

  it("returns null for missing url param on /feed", () => {
    expect(resolveTarget("/feed", params(null))).toBeNull();
  });

  it("returns null for non-http schemes (javascript: is not fetchable)", () => {
    expect(resolveTarget("/feed", params("javascript:alert(1)"))).toBeNull();
  });

  it("returns null for private hosts (SSRF guard)", () => {
    expect(resolveTarget("/feed", params("http://192.168.1.1/admin"))).toBeNull();
    expect(resolveTarget("/feed", params("http://localhost:8080/"))).toBeNull();
  });
});

describe("resolveTarget — path form (morss-style, unmanglable)", () => {
  it("accepts the raw target URL as the path remainder", () => {
    expect(
      resolveTarget("/feed/https://kenyamoja.com/business", params(null)),
    ).toBe("https://kenyamoja.com/business");
  });

  it("accepts a fully percent-encoded path remainder", () => {
    expect(
      resolveTarget("/feed/https%3A%2F%2Fkenyamoja.com%2Fbusiness", params(null)),
    ).toBe("https://kenyamoja.com/business");
  });

  it("accepts http targets with ports and paths", () => {
    expect(
      resolveTarget("/feed/http://example.com:8080/feed.xml", params(null)),
    ).toBe("http://example.com:8080/feed.xml");
  });

  it("returns null for an empty path remainder", () => {
    expect(resolveTarget("/feed/", params(null))).toBeNull();
  });

  it("query param wins over path when both are present", () => {
    expect(
      resolveTarget("/feed/https://a.example/", params("https://b.example/")),
    ).toBe("https://b.example/");
  });
});

describe("canonicalCacheUrl", () => {
  it("normalizes every input form to one cache key", () => {
    const a = canonicalCacheUrl("https://worker.example/feed?url=https%253A%252F%252Fkenyamoja.com%252Fbusiness");
    const b = canonicalCacheUrl("https://worker.example/feed/https://kenyamoja.com/business");
    const c = canonicalCacheUrl("https://worker.example/feed?url=https%3A%2F%2Fkenyamoja.com%2Fbusiness");
    expect(a).toBe(b);
    expect(b).toBe(c);
    expect(a).toBe(
      "https://worker.example/feed?url=" +
        encodeURIComponent("https://kenyamoja.com/business"),
    );
  });
});
