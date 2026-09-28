import { isFetchableUrl } from "./fetcher";

/**
 * Readers, validators, and bots re-normalize feed URLs when you subscribe —
 * most of them percent-ENCODE the nested url= query param again. A worker
 * that decodes exactly once rejects those with a JSON 400, and the reader
 * reports "not a valid feed". So: decode, repeatedly, until the value
 * parses as a fetchable URL — or give up.
 */
const MAX_DECODE_ROUNDS = 3;

function decodeUntilFetchable(raw: string): string | null {
  let cur = raw.trim();
  for (let round = 0; round <= MAX_DECODE_ROUNDS; round++) {
    if (isFetchableUrl(cur)) return cur;
    let next: string;
    try {
      next = decodeURIComponent(cur);
    } catch {
      return null; // malformed percent-escapes — not recoverable
    }
    if (next === cur) return null; // nothing left to decode
    cur = next;
  }
  return null;
}

/**
 * Resolve the feed target from either request shape:
 *  - query form:  /feed?url=<encoded-or-not target>
 *  - path form:   /feed/<full target URL>   (morss-style — readers cannot
 *    re-mangle a plain path, so this is the subscription-proof form)
 * The query param wins when both are present.
 */
export function resolveTarget(pathname: string, params: URLSearchParams): string | null {
  const fromQuery = params.get("url");
  if (fromQuery) return decodeUntilFetchable(fromQuery);
  if (pathname.startsWith("/feed/")) {
    return decodeUntilFetchable(pathname.slice("/feed/".length));
  }
  return null;
}

/**
 * Every accepted request shape (query, path, double-encoded) collapses to
 * ONE canonical cache key, so the edge cache dedupes instead of re-fattening
 * the same source once per URL spelling.
 */
export function canonicalCacheUrl(requestUrl: string): string {
  const u = new URL(requestUrl);
  const target = resolveTarget(u.pathname, u.searchParams);
  const out = new URL(u.origin);
  out.pathname = "/feed";
  out.search = target ? `?url=${encodeURIComponent(target)}` : "";
  return out.toString();
}
