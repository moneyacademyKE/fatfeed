// HTML listing page → synthesized Feed (morss parity: a news section without
// RSS becomes a feed). Single lol-html pass over "*" builds frames; a frame
// whose class looks like a listing-item collects the nearest anchor (link +
// title), an author, a date and a teaser. The innermost container wins, so
// wrappers ("item-list") never swallow their children. Pure transformation:
// string in, plain data out — no network, the Response is a string wrapper.

import type { Feed, FeedItem } from "./parse";

interface Pending {
  link?: string;
  rawTitle?: string;
  author?: string;
  dateText?: string;
  teaser?: string;
  titleishAnchor?: string;
  titleishText?: string;
  plainAnchors: { link: string; text: string }[];
}

interface Frame {
  tag: string;
  cls: string;
  href?: string;
  datetime?: string;
  text: string; // accumulated text of the whole subtree
  item: Pending | null; // set when this frame is a candidate container
  titleish: boolean; // class looks like a title/headline container
  produced: number; // containers finalized inside this container
}

const MAX_INPUT = 2_000_000;

const VOID_TAGS = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta",
  "param", "source", "track", "wbr",
]);

const JUNK = /(menu|nav|footer|comment|share|promo|advert|widget|social|breadcrumb|pagination|sidebar|related|inner)/i;
const ITEM_CLASS = /\b(news[-_ ]?)?items?\b|\b(story|stories|post|entry|entries|card|result)s?\b/i;
const TITLE_CLASS = /(title|headline)/i;
const AUTHOR_CLASS = /(author|source|byline|publisher|outlet)/i;
const DATE_CLASS = /(date|time)/i;
const BODY_CLASS = /(body|summary|excerpt|snippet|desc)/i;
const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9,
  oct: 10, nov: 11, dec: 12,
};

const decodeEntities = (s: string): string =>
  s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&nbsp;/gi, " ")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&apos;|&#039;|&#39;/gi, "'")
    .replace(/&amp;/gi, "&");

const cleanText = (s: string): string => decodeEntities(s).replace(/\s+/g, " ").trim();

/** "28 Sep 2026" → "2026-09-28T00:00:00+03:00" (EAT; listings carry no zone). */
function toIsoDate(raw: string): string | undefined {
  const m = raw.match(/(\d{1,2})\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})/);
  if (m) {
    const month = MONTHS[m[2].slice(0, 3).toLowerCase()];
    if (month) {
      const dd = String(Number(m[1])).padStart(2, "0");
      const mm = String(month).padStart(2, "0");
      return `${m[3]}-${mm}-${dd}T00:00:00+03:00`;
    }
  }
  return undefined;
}

const stripAuthor = (title: string, author?: string): string => {
  let t = title;
  if (author && t.toLowerCase().startsWith(author.toLowerCase())) {
    t = t.slice(author.length);
  }
  return t.replace(/^[\s→•·\-–|]+/, "").trim();
};

const attr = (attrs: [string, string][], name: string): string | undefined =>
  attrs.find(([n]) => n === name)?.[1];

export async function pageToFeed(html: string, pageUrl: string): Promise<Feed> {
  const empty: Feed = { title: "", link: pageUrl, description: "", items: [] };
  if (!html || html.length > MAX_INPUT) return empty;

  const items: FeedItem[] = [];
  const seen = new Set<string>();
  let firstTitle: string | undefined; // first <title> frame with text wins
  const stack: Frame[] = [];

  const nearestItem = (): { pending: Pending; frame: Frame } | null => {
    for (let i = stack.length - 1; i >= 0; i--) {
      if (stack[i].item) return { pending: stack[i].item!, frame: stack[i] };
    }
    return null;
  };

  const finalize = (frame: Frame): void => {
    const p = frame.item;
    if (!p || frame.produced > 0) return;
    const anchor =
      p.titleishAnchor !== undefined
        ? { link: p.titleishAnchor, text: p.titleishText ?? "" }
        : p.plainAnchors.sort((a, b) => b.text.length - a.text.length)[0];
    if (!anchor || anchor.link.length < 12) return;
    const author = cleanText(p.author ?? "");
    const title = stripAuthor(cleanText(anchor.text), author || undefined);
    if (!title || title.length < 12) return;
    if (seen.has(anchor.link)) return;
    seen.add(anchor.link);

    let teaser = "";
    if (p.teaser) {
      let t = cleanText(p.teaser);
      const date = cleanText(p.dateText ?? "");
      if (date && t.startsWith(date)) t = t.slice(date.length);
      teaser = t.replace(/^[\s→•·\-–|]+/, "").trim();
    }

    items.push({
      title,
      link: anchor.link,
      guid: anchor.link,
      published: p.dateText ? toIsoDate(cleanText(p.dateText)) : undefined,
      author: author || undefined,
      descriptionHtml: teaser || undefined,
      categories: [],
    });
  };

  const pop = (f: Frame): void => {
    const i = stack.lastIndexOf(f);
    if (i === -1) return;
    stack.length = i;

    if (f.tag === "title" && !firstTitle) firstTitle = cleanText(f.text);

    if (f.item) {
      finalize(f);
      const parent = nearestItem();
      if (parent) parent.frame.produced++;
      return;
    }
    const target = nearestItem();
    if (!target) return;
    const { pending } = target;
    const text = cleanText(f.text);

    if (f.tag === "a" && f.href && /^https?:\/\//i.test(f.href) && text.length >= 12) {
      if ((stack.some((fr) => fr.titleish) || f.titleish) && pending.titleishAnchor === undefined) {
        pending.titleishAnchor = f.href;
        pending.titleishText = f.text;
      } else {
        pending.plainAnchors.push({ link: f.href, text: f.text });
      }
    }
    if (f.cls && AUTHOR_CLASS.test(f.cls) && text && !pending.author) pending.author = f.text;
    if ((f.tag === "time" || (f.cls && DATE_CLASS.test(f.cls))) && text && !pending.dateText) {
      pending.dateText = f.datetime ?? f.text;
    }
    if (f.cls && BODY_CLASS.test(f.cls) && text.length >= 20 && !pending.teaser) {
      pending.teaser = f.text;
    }
  };

  const handler = {
    element(el: Element): void {
      const tag = el.tagName;
      const attrs: [string, string][] = [];
      for (const pair of el.attributes) attrs.push(pair as [string, string]);
      const cls = (attr(attrs, "class") ?? "").trim();
      if (VOID_TAGS.has(tag)) return; // never gets an end-tag event

      const junk = JUNK.test(cls);
      const f: Frame = {
        tag,
        cls,
        text: "",
        item: !junk && ITEM_CLASS.test(cls) && tag !== "a" ? { plainAnchors: [] } : null,
        titleish: !junk && TITLE_CLASS.test(cls) && !ITEM_CLASS.test(cls),
        produced: 0,
      };
      if (tag === "a") f.href = attr(attrs, "href");
      if (tag === "time" || DATE_CLASS.test(cls)) f.datetime = attr(attrs, "datetime");
      stack.push(f);
      try {
        el.onEndTag(() => pop(f));
      } catch {
        pop(f); // self-closing (SVG etc.) — no children anyway
      }
    },
    text(t: Text): void {
      for (const fr of stack) fr.text += t.text;
    },
  };

  const rewriter = new HTMLRewriter()
    .on("*", handler)
    .onDocument({ end(): void { while (stack.length) pop(stack[stack.length - 1]); } });

  await rewriter.transform(new Response(html)).text();

  return {
    title: firstTitle ?? "",
    link: pageUrl,
    description: `Generated by fatfeed from ${pageUrl}`,
    items,
  };
}
