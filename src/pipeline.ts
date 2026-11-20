import { extractArticle } from "./extract";
import { parseFeed } from "./parse";
import type { Feed } from "./parse";
import { pageToFeed } from "./page2feed";
import { buildRss } from "./serialize";

export type ArticleFetcher = (url: string) => Promise<Response | null>;

export interface FattenOpts {
  maxItems?: number;
  concurrency?: number;
}

export interface FattenResult {
  rss: string;
  total: number;
  fattened: number;
  failed: number;
}

// Keep one request bounded: each item can consume one upstream fetch.
// Twelve preserves a useful digest while cutting worst-case fan-out by 40%.
const DEFAULT_MAX_ITEMS = 12;
const DEFAULT_CONCURRENCY = 4;

/**
 * Parse a feed (or, when the source turns out to be an HTML listing page,
 * synthesize one from it — morss parity), fetch every item's article page,
 * extract the full content, and re-serialize as RSS 2.0. Items whose article
 * can't be fetched or extracted keep their original description —
 * degradation, never data loss.
 */
export async function fattenFeed(
  source: string,
  feedUrl: string,
  selfUrl: string,
  fetchArticle: ArticleFetcher,
  opts?: FattenOpts,
): Promise<FattenResult> {
  let feed: Feed;
  try {
    feed = parseFeed(source);
  } catch (err) {
    // Not RSS/Atom/RDF — try it as an HTML listing page.
    feed = await pageToFeed(source, feedUrl);
    if (feed.items.length === 0) {
      throw new Error(
        `not a feed, and no listing items found on the page (${(err as Error).message})`,
      );
    }
  }
  const maxItems = opts?.maxItems ?? DEFAULT_MAX_ITEMS;
  const concurrency = Math.max(1, opts?.concurrency ?? DEFAULT_CONCURRENCY);

  feed.items = feed.items.slice(0, maxItems);

  let fattened = 0;
  let failed = 0;

  for (let i = 0; i < feed.items.length; i += concurrency) {
    const batch = feed.items.slice(i, i + concurrency);
    await Promise.all(
      batch.map(async (item) => {
        if (!item.link) return; // nothing to fatten, keep as-is
        let res: Response | null = null;
        try {
          res = await fetchArticle(item.link);
        } catch {
          res = null;
        }
        if (!res || !res.ok) {
          failed++;
          return;
        }
        try {
          const art = await extractArticle(await res.text(), item.link);
          // Replace only when the extraction carries more real text than
          // what the feed already had — a 300-char stub must never evict
          // a 300-char teaser.
          const textLen = (s: string): number => s.replace(/<[^>]*>/g, "").trim().length;
          if (art && textLen(art.html) > textLen(item.descriptionHtml ?? "")) {
            item.descriptionHtml = art.html;
            fattened++;
          } else {
            failed++;
          }
        } catch {
          failed++;
        }
      }),
    );
  }

  feed.comment =
    `fatfeed: ${feed.items.length} items, ${fattened} fattened, ${failed} failed · source ${feedUrl}`;

  return {
    rss: buildRss(feed, selfUrl),
    total: feed.items.length,
    fattened,
    failed,
  };
}
