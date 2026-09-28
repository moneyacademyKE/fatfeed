import type { Feed } from "./parse";

export function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

const escapeText = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const escapeAttr = (s: string): string =>
  escapeText(s).replace(/"/g, "&quot;");

const pubDate = (raw: string | undefined): string | undefined => {
  if (!raw) return undefined;
  const d = new Date(raw);
  return isNaN(d.getTime()) ? raw : d.toUTCString();
};

export function buildRss(feed: Feed, selfUrl: string): string {
  const out: string[] = [];
  out.push('<?xml version="1.0" encoding="UTF-8"?>');
  out.push(
    '<rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/" ' +
      'xmlns:content="http://purl.org/rss/1.0/modules/content/" ' +
      'xmlns:atom="http://www.w3.org/2005/Atom">',
  );
  out.push("<channel>");
  if (feed.comment) {
    out.push(`<!-- ${feed.comment.replace(/--/g, "–")} -->`);
  }
  out.push(`<title>${escapeXml(feed.title)}</title>`);
  out.push(`<link>${escapeXml(feed.link)}</link>`);
  out.push(`<description>${escapeXml(feed.description)}</description>`);
  out.push("<generator>fatfeed</generator>");
  out.push(
    `<atom:link href="${escapeAttr(selfUrl)}" rel="self" type="application/rss+xml"/>`,
  );

  for (const item of feed.items) {
    out.push("<item>");
    if (item.title) out.push(`<title>${escapeXml(item.title)}</title>`);
    if (item.link) out.push(`<link>${escapeXml(item.link)}</link>`);
    if (item.guid) out.push(`<guid isPermaLink="false">${escapeXml(item.guid)}</guid>`);
    const date = pubDate(item.published);
    if (date) out.push(`<pubDate>${escapeXml(date)}</pubDate>`);
    if (item.author) out.push(`<dc:creator>${escapeXml(item.author)}</dc:creator>`);
    for (const c of item.categories) out.push(`<category>${escapeXml(c)}</category>`);
    if (item.descriptionHtml) {
      out.push(`<content:encoded>${escapeXml(item.descriptionHtml)}</content:encoded>`);
    }
    out.push("</item>");
  }

  out.push("</channel>");
  out.push("</rss>");
  return out.join("\n");
}

export { escapeText as escapeHtmlText };
