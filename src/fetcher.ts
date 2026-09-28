export const USER_AGENT =
  "fatfeed/0.1 (+https://github.com/moneyacademyKE/fatfeed)";

const DEFAULT_TIMEOUT_MS = 10_000;
const MAX_FEED_BYTES = 5_000_000;

// RFC1918 / link-local / loopback — workers shouldn't be an SSRF relay.
const PRIVATE_HOST =
  /^(localhost|127\.|0\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[::1\])/i;

export function isFetchableUrl(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return false;
  return !PRIVATE_HOST.test(url.hostname);
}

async function timedFetch(
  url: string,
  accept: string,
  timeoutMs: number,
): Promise<Response | null> {
  try {
    return await fetch(url, {
      headers: { "user-agent": USER_AGENT, accept },
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    return null;
  }
}

export function fetchArticle(
  url: string,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<Response | null> {
  return timedFetch(url, "text/html,application/xhtml+xml", timeoutMs);
}

export interface FeedResponse {
  xml: string;
  status: number;
  contentType: string;
}

export async function fetchFeedSource(
  url: string,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<FeedResponse | { error: string; status: number }> {
  const res = await timedFetch(url, "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8", timeoutMs);
  if (!res) return { error: "upstream feed unreachable or timed out", status: 504 };
  if (!res.ok) return { error: `upstream feed returned ${res.status}`, status: 502 };
  const declared = Number(res.headers.get("content-length") ?? 0);
  if (declared > MAX_FEED_BYTES) return { error: "feed too large", status: 413 };
  const xml = await res.text();
  if (xml.length > MAX_FEED_BYTES) return { error: "feed too large", status: 413 };
  return { xml, status: res.status, contentType: res.headers.get("content-type") ?? "" };
}
